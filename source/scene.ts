import type { Element } from "./element.js";
import { EventDispatcher } from "./event_dispatcher.js";
import * as Game from "./game.js";

export interface SceneLoopOptions extends Game.GameLoopOptions {
    /** Go on calling it while the scene is paused, for example to resume with a gamepad. `false` by default. */
    whilePaused?: boolean;
}

/** The options of `Scene.listen()`. The scene removes the listener itself, so there's no `signal`. */
export type SceneListenOptions = Omit<AddEventListenerOptions, "signal">;

let current: Scene | null = null;
let next: Scene | null | undefined; // `undefined` when there's nothing to change to
let changing = false;

/**
 * One screen of a game: a menu, a level, "game over". What's added through the scene is removed when the game goes to
 * another one: elements (with their tweens), callbacks and listeners. What's added with `Game.addElement()` or
 * `Game.addToGameLoop()` stays.
 *
 * Basic Usage:
 *
 *     class Level extends Game.Scene {
 *         override enter() {
 *             const player = new Game.Circle({ x: 50, y: 50, radius: 10, color: "green" });
 *
 *             this.addElement(player);
 *             this.addToGameLoop((deltaTime) => { player.x += 50 * deltaTime; });
 *             this.listen(window, "keydown", ({ key }) => {
 *                 if (key === "p") this.paused = !this.paused;
 *                 if (key === "Escape") Game.setScene(new Menu());
 *             });
 *         }
 *     }
 *
 *     Game.setScene(new Level());
 *
 * Examples -- `snake`, `2048`, `minesweeper`, `tower_defense`, `gem_tower_defense`, `echo_woods`
 */
export class Scene {
    /**
     * Stop the callbacks of the scene, and the logic, tweens and `collision` events of its elements. They go on from
     * the same point. It's still drawn, and its listeners still work, so a key can resume it. Sounds, the camera and
     * what's outside of the scene go on.
     */
    paused = false;

    private _active = false;
    private _exits: (() => void)[] = [];

    /** Whether it's the current scene. Check it after an `await`, as the game can be in another scene by then. */
    get active() {
        return this._active;
    }

    /** Set the screen up. To override. */
    enter() {}

    /** Called before the scene is removed, while everything is still there. To override, when that's needed. */
    exit() {}

    /**
     * Add elements to a canvas, for as long as the scene lasts. They're destroyed when it ends. One that's taken out
     * of the canvas before that (with `Game.removeElement()`) no longer belongs to the scene.
     *
     * @param canvasId The canvas, the first one by default.
     */
    addElement(element: Element | readonly Element[], canvasId?: number) {
        this._checkActive();

        const elements = Array.isArray(element)
            ? (element as readonly Element[]).slice()
            : [element as Element];

        Game.addElement(elements, canvasId);
        for (const one of elements) one._scene = this;
    }

    /**
     * Add a callback to the game loop, for as long as the scene lasts. For a timeout, set `interval` to `false`.
     *
     * @param callback It receives the time since the last update, in seconds.
     */
    addToGameLoop(
        callback: (deltaTime: number) => any,
        options?: SceneLoopOptions,
    ) {
        this._checkActive();
        Game._addSceneCallback(this, callback, options);
    }

    /**
     * Listen to an event of the page or of an object of the engine, for as long as the scene lasts. It also works
     * while the scene is paused.
     *
     * @param options For events of the page, like in `addEventListener()`.
     */
    listen<K extends keyof WindowEventMap>(
        target: Window,
        type: K,
        listener: (event: WindowEventMap[K]) => void,
        options?: SceneListenOptions,
    ): void;
    listen<K extends keyof DocumentEventMap>(
        target: Document,
        type: K,
        listener: (event: DocumentEventMap[K]) => void,
        options?: SceneListenOptions,
    ): void;
    listen<K extends keyof HTMLElementEventMap>(
        target: HTMLElement,
        type: K,
        listener: (event: HTMLElementEventMap[K]) => void,
        options?: SceneListenOptions,
    ): void;
    listen(
        target: EventTarget | EventDispatcher,
        type: string,
        listener: (event: any) => void,
        options?: SceneListenOptions,
    ): void;
    listen(
        target: EventTarget | EventDispatcher,
        type: string,
        listener: (event: any) => void,
        options?: SceneListenOptions,
    ) {
        this._checkActive();

        // its own function, so that it doesn't take away the same listener added by something else
        const call = (event: any) => listener(event);

        if (target instanceof EventDispatcher) {
            target.addEventListener(type, call);
        } else {
            target.addEventListener(type, call, options);
        }

        this._exits.push(() => {
            if (target instanceof EventDispatcher) {
                target.removeEventListener(type, call);
            } else {
                target.removeEventListener(type, call, options);
            }
        });
    }

    /** Call a function when the scene ends, to remove something else: `this.onExit(() => message.clear())`. */
    onExit(callback: () => void) {
        this._checkActive();
        this._exits.push(callback);
    }

    private _checkActive() {
        if (!this._active) {
            throw new Error(
                "This scene isn't active. Add to it from enter() on, and until the game goes to another scene.",
            );
        }
    }

    /** @internal */
    _start() {
        this.paused = false;
        this._active = true;
        this.enter();
    }

    /**
     * Clean everything up, even when a part of it fails.
     * @internal
     */
    _end(errors: unknown[]) {
        const attempt = (callback: () => void) => {
            try {
                callback();
            } catch (error) {
                errors.push(error);
            }
        };

        attempt(() => this.exit());

        for (let exit = this._exits.pop(); exit; exit = this._exits.pop()) {
            attempt(exit);
        }

        this._active = false;
        attempt(() => Game._removeScene(this));
    }
}

/**
 * Go to another scene, or to none with `null`. The one before is left first (see `Scene`). The same scene again starts
 * it over.
 *
 * In the game's logic (a callback, a tween, `logic()`, a collision) it happens at the end of the update, so the code
 * after it still runs in the old scene. Anywhere else it happens right away.
 */
export function setScene(scene: Scene | null) {
    next = scene;

    if (!Game._isUpdating()) {
        _changeScene();
    }
}

/** The current scene, or `null`. */
export function getScene() {
    return current;
}

/**
 * Go to the scene that was asked for, if any. An error doesn't keep the game in between two scenes.
 * @internal
 */
export function _changeScene() {
    if (changing) return;

    const errors: unknown[] = [];
    changing = true;

    while (next !== undefined) {
        const scene: Scene | null = next;
        next = undefined;

        current?._end(errors);
        current = scene;

        try {
            scene?._start();
        } catch (error) {
            errors.push(error);
        }
    }

    changing = false;
    if (errors.length > 0) throw errors[0];
}
