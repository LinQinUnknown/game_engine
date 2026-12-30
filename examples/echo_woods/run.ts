import * as Game from "../../source/index";
import {
    IDLE,
    type Keys,
    type Room,
    type RoomEvent,
    type RoomState,
} from "./room";

/** What the echo does: the keys of each step, from the step in which it appears. */
interface Recording {
    readonly start: number;
    readonly keys: readonly Keys[];
}

const FPS = 60;
const LIMIT = 10 * FPS; // how far a rewind goes back
const SPEED = 2; // steps back per update
const SHORT = FPS / 2; // undoing less than this makes no echo, and a rewind can go on for this long
const SAFE = 10; // steps on the floor for a place to go back to after a fall

const NAMES = ["left", "right", "jump", "down"] as const;
const ALL_KEYS = [...NAMES, "rewind"] as const;

/**
 * A room that's being played: it goes back in time, and turns what was undone into the echo.
 *
 * The timeline drops the undone steps when the game goes on, so this keeps the player's keys itself.
 */
export class Run {
    /** How often the player used the key. A fall doesn't count. */
    rewinds = 0;
    private readonly first: RoomState;
    private timeline: Game.Timeline<
        readonly [Keys, Keys],
        RoomState,
        RoomEvent[]
    >;
    private keys: Keys[] = []; // the player's, from the oldest step still on the timeline
    private keysStart = 0;
    private echo: Recording | null = null;
    private last: { at: number; undone: readonly Keys[] } | null = null; // the last release of the key
    private from: number | null = null; // where the rewind with the key began
    private falling = false; // going back after a fall
    private readonly blocked = new Set<keyof Keys | "rewind">(); // until they're let go

    constructor(readonly room: Room) {
        this.first = room.getState();
        this.timeline = this.makeTimeline();
    }

    private makeTimeline() {
        return new Game.Timeline(this.room, { interval: 30, capacity: LIMIT });
    }

    /** With the key, or after a fall. */
    get rewinding() {
        return this.falling || this.from !== null;
    }

    /** How much can still be undone. */
    get secondsLeft() {
        return (this.timeline.position - this.getLimit()) / FPS;
    }

    private getLimit() {
        const { start, position } = this.timeline;

        return Math.max(start, (this.from ?? position) - LIMIT);
    }

    /**
     * Go on by a step, and get what happened in it. While the key to rewind is held, and after a fall, it goes back
     * instead.
     */
    update(keys: Keys, rewind: boolean): RoomEvent[] {
        const { timeline } = this;

        if (this.falling) {
            this.returnToLedge();
            return [];
        }

        const pressed = this.filterKeys(keys, rewind);

        if (pressed.rewind) {
            this.from ??= timeline.position;
            timeline.seek(Math.max(this.getLimit(), timeline.position - SPEED));
            return [];
        }
        if (this.from !== null) this.release(this.from);

        const { position } = timeline;
        const { echo } = this;
        const events = timeline.step([
            pressed.keys,
            echo?.keys[position - echo.start] ?? IDLE,
        ]);

        if (timeline.start > this.keysStart) {
            this.keys.splice(0, timeline.start - this.keysStart);
            this.keysStart = timeline.start;
        }
        this.keys.length = position - this.keysStart;
        this.keys.push(pressed.keys);
        this.falling = events.includes("fall");

        return events;
    }

    /** Put the room back to its start. Who holds a direction goes on walking. */
    restart() {
        this.room.setState(this.first);
        this.timeline = this.makeTimeline();
        this.keys = [];
        this.keysStart = 0;
        this.echo = null;
        this.last = null;
        this.from = null;
        this.falling = false;
        this.blockKeys(["jump", "rewind"]);
    }

    /** Without the keys that are blocked. */
    private filterKeys(keys: Keys, rewind: boolean) {
        const { blocked } = this;

        for (const name of NAMES) {
            if (!keys[name]) blocked.delete(name);
        }
        if (!rewind) blocked.delete("rewind");

        const isPressed = (name: keyof Keys) =>
            keys[name] && !blocked.has(name);

        return {
            keys: {
                left: isPressed("left"),
                right: isPressed("right"),
                jump: isPressed("jump"),
                down: isPressed("down"),
            },
            rewind: rewind && !blocked.has("rewind"),
        };
    }

    private blockKeys(names: readonly (keyof Keys | "rewind")[]) {
        for (const name of names) this.blocked.add(name);
    }

    /** The keys from here to a step that was just undone. */
    private undoneKeys(end: number) {
        return this.keys.slice(
            this.timeline.position - this.keysStart,
            end - this.keysStart,
        );
    }

    /** Decide what becomes the echo, after a rewind with the key that began at a step. */
    private release(from: number) {
        const { last } = this;
        const { position } = this.timeline;
        const goesOn = last !== null && from - last.at < SHORT;

        this.from = null;
        if (position < from && !goesOn) this.rewinds++;

        // It only undid the moments since the last one.
        if (goesOn && position >= last.at) return;

        const undone = goesOn
            ? [...this.undoneKeys(last.at), ...last.undone]
            : this.undoneKeys(from);

        this.last = { at: position, undone };

        if (undone.length >= SHORT)
            this.place({ start: position, keys: undone });
        else this.keepEcho();
    }

    /** Going back past the step where the echo appeared removes it. Put it back, with a recording that starts here. */
    private keepEcho() {
        const { echo } = this;
        const { position } = this.timeline;

        if (echo && position < echo.start) {
            this.place({
                start: position,
                keys: [...this.undoneKeys(echo.start), ...echo.keys],
            });
        }
    }

    private place(echo: Recording) {
        this.echo = echo;
        this.room.spawnEcho();
        this.timeline.capture();
    }

    private returnToLedge() {
        const { timeline, room } = this;

        timeline.seek(timeline.position - SPEED);

        if (room.player.standing >= SAFE) {
            this.falling = false;
            this.last = null;
            this.blockKeys(ALL_KEYS);
            this.keepEcho();
        } else if (timeline.position === timeline.start) {
            this.restart();
            this.blockKeys(ALL_KEYS);
        }
    }
}

/** The time and the number of rewinds, like `3:07 · 12 rewinds`. */
export function describeResult(steps: number, rewinds: number) {
    const seconds = Math.floor(steps / FPS);
    const rest = String(seconds % 60).padStart(2, "0");

    return `${Math.floor(seconds / 60)}:${rest} · ${rewinds} ${rewinds === 1 ? "rewind" : "rewinds"}`;
}
