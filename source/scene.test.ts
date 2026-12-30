// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as Game from "./index";
import { advanceFrame, resetGame, stubCanvasContext } from "./testing";

const { Scene, setScene, getScene } = Game;

beforeEach(async () => {
    stubCanvasContext();
    await Game.init({
        container: document.body,
        width: 100,
        height: 100,
        startPaused: true,
    });
});

afterEach(() => {
    resetGame();
    vi.restoreAllMocks();
});

const box = () => new Game.Rectangle({ width: 10, height: 10, color: "red" });
const onCanvas = () => Game.getCanvas().getAllChildren();
const run = (steps: number) => {
    for (let step = 0; step < steps; step++) Game.step(0.1);
};

/** A scene that's set up by a function. */
class Test extends Scene {
    left = 0;
    constructor(private readonly setUp: (scene: Test) => void = () => {}) {
        super();
    }
    override enter() {
        this.setUp(this);
    }
    override exit() {
        this.left++;
    }
}

describe("changing the scene", () => {
    test("removes what was added to the scene before, and nothing else", () => {
        const stays = box();
        const everywhere = vi.fn();
        Game.addElement(stays);
        Game.addToGameLoop(everywhere);
        const element = box();
        const child = box();
        const group = new Game.Container({ children: child });
        const loop = vi.fn();
        const key = vi.fn();
        const first = new Test((scene) => {
            scene.addElement([element, group]);
            scene.addToGameLoop(loop);
            scene.listen(window, "keydown", key);
        });

        setScene(first);
        expect(getScene()).toBe(first);
        expect(first.active).toBe(true);
        expect(onCanvas()).toEqual([stays, element, group]);
        run(1);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
        expect(loop).toHaveBeenCalledTimes(1);
        expect(key.mock.lastCall?.[0].key).toBe("a");

        const second = new Test();
        setScene(second);
        expect(getScene()).toBe(second);
        expect([first.active, first.left]).toEqual([false, 1]);
        expect(onCanvas()).toEqual([stays]);
        expect([element, group].every((one) => one.isDestroyed())).toBe(true);
        run(1);
        window.dispatchEvent(new KeyboardEvent("keydown"));
        expect(child.isDestroyed()).toBe(true);
        expect(loop).toHaveBeenCalledTimes(1);
        expect(key).toHaveBeenCalledTimes(1);
        expect(everywhere).toHaveBeenCalledTimes(2);

        setScene(null);
        expect(getScene()).toBeNull();
        expect(second.left).toBe(1);
    });

    test("during an update waits for its end", () => {
        const next = new Test((scene) => scene.addElement(box()));
        const order: string[] = [];
        const first = new Test((scene) => {
            const element = box();
            element.logicEnabled = true;
            element.logic = () => order.push("logic");
            scene.addElement(element);
            scene.addToGameLoop(() => {
                setScene(next);
                order.push(getScene() === scene ? "still here" : "gone");
                scene.addElement(box()); // it can still go on
            });
        });
        setScene(first);
        run(1);
        expect(order).toEqual(["still here", "logic"]);
        expect(getScene()).toBe(next);
        expect(onCanvas()).toHaveLength(1);
    });

    test("in the last call of an update wins", () => {
        const skipped = new Test();
        const enter = vi.spyOn(skipped, "enter");
        const last = new Test();
        setScene(
            new Test((scene) =>
                scene.addToGameLoop(() => {
                    setScene(skipped);
                    setScene(last);
                }),
            ),
        );
        run(1);
        expect(getScene()).toBe(last);
        expect(enter).not.toHaveBeenCalled();
        expect(skipped.left).toBe(0);
    });

    test("happens between two steps of the same frame", () => {
        Game.setFixedTimestep(0.1);
        const steps: string[] = [];
        const second = new Test((scene) =>
            scene.addToGameLoop(() => steps.push("second")),
        );
        setScene(
            new Test((scene) =>
                scene.addToGameLoop(() => {
                    steps.push("first");
                    setScene(second);
                }),
            ),
        );
        advanceFrame(0.1);
        advanceFrame(0.2);
        expect(steps).toEqual(["first", "second", "second"]);
    });

    test("from enter() or exit() waits for the change under way", () => {
        const order: string[] = [];
        const last = new Test(() => order.push("last"));
        const loader = new Test((scene) => {
            setScene(last);
            order.push(getScene() === scene ? "loader" : "wrong");
            scene.addElement(box());
        });
        setScene(loader);
        expect(order).toEqual(["loader", "last"]);
        expect(getScene()).toBe(last);
        expect(loader.left).toBe(1);
        expect(onCanvas()).toEqual([]);

        const other = new Test(() => order.push("other"));
        last.exit = () => setScene(other);
        const skipped = new Test(() => order.push("next"));
        setScene(skipped);
        expect(order.slice(2)).toEqual(["next", "other"]);
        expect(getScene()).toBe(other);
    });

    test("to the same one leaves it and enters it again", () => {
        const loop = vi.fn();
        const scene = new Test((self) => {
            self.addElement(box());
            self.addToGameLoop(loop);
        });
        setScene(scene);
        const [before] = onCanvas();
        scene.paused = true;
        setScene(scene);
        expect(scene.left).toBe(1);
        expect(scene.paused).toBe(false);
        expect(onCanvas()).toHaveLength(1);
        expect(onCanvas()[0]).not.toBe(before);
        run(1);
        expect(loop).toHaveBeenCalledTimes(1);
    });

    test("from a click on an element, a tween and a collision", () => {
        const end = () =>
            setScene(new Test((scene) => scene.addElement(box())));
        setScene(
            new Test((scene) => {
                const button = box();
                button.addEventListener("click", end);
                scene.addElement(button);
                button.dispatchEvent("click");
            }),
        );
        expect(onCanvas()).toHaveLength(1);

        setScene(
            new Test((scene) => {
                const element = box();
                scene.addElement([element, box()]);
                new Game.Tween(element).wait(0.1).call(end).start();
            }),
        );
        run(1);
        expect(onCanvas()).toHaveLength(1);
        expect(Game.Tween._tweens).toEqual([]);

        const hits = vi.fn(end);
        setScene(
            new Test((scene) => {
                const all = Array.from({ length: 4 }, box);
                for (const element of all) {
                    element.category = element.collidesWith = 1;
                    element.addEventListener("collision", hits);
                }
                scene.addElement(all);
            }),
        );
        run(3);
        expect(hits).toHaveBeenCalledTimes(12); // each with the 3 others, in the first step only
        expect(onCanvas()).toHaveLength(1);
    });

    test("a key press that ended a scene isn't seen by the next one", () => {
        const keys = new Game.Keyboard({ next: "Space" });
        const press = (scene: Test) =>
            scene.addToGameLoop(() => {
                if (keys.wasPressed("next")) setScene(new Test(press));
            });
        const first = new Test(press);
        setScene(first);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        run(1);
        const second = getScene();
        expect(second).not.toBe(first);
        run(3);
        expect(getScene()).toBe(second);
        keys.destroy();
    });

    test("many times doesn't leave anything behind", () => {
        const target = new Game.EventDispatcher();
        const heard = vi.fn();
        const loop = vi.fn();
        for (let round = 0; round < 50; round++) {
            setScene(
                new Test((scene) => {
                    const element = box();
                    scene.addElement(element);
                    scene.addToGameLoop(loop);
                    scene.listen(target, "hit", heard);
                    scene.listen(document, "click", heard);
                    new Game.Tween(element).to({ x: 50 }, 9).start();
                }),
            );
            Game.step(0.1);
        }
        loop.mockClear();
        run(1);
        target.dispatchEvent("hit");
        document.dispatchEvent(new MouseEvent("click"));
        expect(loop).toHaveBeenCalledTimes(1);
        expect(heard).toHaveBeenCalledTimes(2);
        expect(onCanvas()).toHaveLength(1);
        expect(Game.Tween._tweens).toHaveLength(1);
    });
});

describe("what belongs to a scene", () => {
    test("elements on any canvas, but not the ones that were taken out", () => {
        const layer = new Game.Canvas({ width: 100, height: 100 });
        const id = Game.addCanvas(layer);
        const kept = box();
        const moved = box();
        const group = new Game.Container();
        Game.addElement(group);
        setScene(
            new Test((scene) => {
                scene.addElement(box(), id);
                scene.addElement([kept, moved]);
            }),
        );
        Game.removeElement(kept);
        group.addChild(moved);
        setScene(null);
        run(1);
        expect(layer.getAllChildren()).toEqual([]);
        expect([kept, moved].some((one) => one.isDestroyed())).toBe(false);
        expect(group.getAllChildren()).toEqual([moved]);
    });

    test("callbacks with a delay, and ones that are called once", () => {
        const often = vi.fn();
        const once = vi.fn();
        setScene(
            new Test((scene) => {
                scene.addToGameLoop(often, { delay: 0.2 });
                scene.addToGameLoop(once, { delay: 0.3, interval: false });
            }),
        );
        run(6);
        expect([often, once].map((call) => call.mock.calls.length)).toEqual([
            3, 1,
        ]);
    });

    test("onExit() runs the newest first, while everything is still there", () => {
        const order: string[] = [];
        const element = box();
        setScene(
            new Test((scene) => {
                scene.addElement(element);
                scene.onExit(() => order.push("first"));
                scene.onExit(() =>
                    order.push(element.isDestroyed() ? "late" : "second"),
                );
            }),
        );
        setScene(null);
        expect(order).toEqual(["second", "first"]);
        setScene(null);
        expect(order).toHaveLength(2);
    });

    test("nothing can be added before it's entered or after it's left", () => {
        const scene = new Test();
        const adding = [
            () => scene.addElement(box()),
            () => scene.addToGameLoop(() => {}),
            () => scene.listen(window, "keydown", () => {}),
            () => scene.onExit(() => {}),
        ];
        for (const add of adding) expect(add).toThrow(/isn't active/);
        setScene(scene);
        for (const add of adding) expect(add).not.toThrow();
        setScene(null);
        for (const add of adding) expect(add).toThrow(/isn't active/);
        expect(onCanvas()).toEqual([]);
    });
});

describe("an error", () => {
    test("in enter() leaves a scene that can be left", () => {
        const loop = vi.fn();
        const broken = new Test((scene) => {
            scene.addElement(box());
            scene.addToGameLoop(loop);
            throw new Error("no level");
        });
        expect(() => setScene(broken)).toThrow("no level");
        expect(getScene()).toBe(broken);
        const next = new Test();
        setScene(next);
        run(1);
        expect(getScene()).toBe(next);
        expect(onCanvas()).toEqual([]);
        expect(loop).not.toHaveBeenCalled();
    });

    test("while leaving still cleans up and enters the next one", () => {
        const others = vi.fn();
        const loop = vi.fn();
        const broken = new Test((scene) => {
            scene.addElement(box());
            scene.addToGameLoop(loop);
            scene.onExit(others);
            scene.onExit(() => {
                throw new Error("from onExit");
            });
        });
        broken.exit = () => {
            throw new Error("from exit");
        };
        setScene(broken);
        const next = new Test();
        expect(() => setScene(next)).toThrow("from exit");
        expect(getScene()).toBe(next);
        expect(next.active).toBe(true);
        expect(others).toHaveBeenCalledTimes(1);
        expect(onCanvas()).toEqual([]);
        run(1);
        expect(loop).not.toHaveBeenCalled();
    });

    test("in an update doesn't keep the scene from changing later", () => {
        setScene(new Test());
        const next = new Test();
        Game.addToGameLoop(
            () => {
                setScene(next);
                throw new Error("in the loop");
            },
            { interval: false },
        );
        expect(() => Game.step(0.1)).toThrow("in the loop");
        run(1);
        expect(getScene()).toBe(next);
        setScene(null);
        expect(getScene()).toBeNull();
    });
});

describe("paused", () => {
    test("stops callbacks, logic and tweens, and goes on where it was", () => {
        const loop = vi.fn();
        const late = vi.fn();
        const outside = vi.fn();
        const always = vi.fn();
        const mover = box();
        const inner = box();
        for (const element of [mover, inner]) {
            element.logicEnabled = true;
            element.logic = (deltaTime) => {
                element.y += deltaTime;
            };
        }
        const other = box();
        Game.addElement(other);
        const scene = new Test((self) => {
            self.addElement([mover, new Game.Container({ children: inner })]);
            self.addToGameLoop(loop);
            self.addToGameLoop(late, { delay: 0.5 });
            self.addToGameLoop(always, { whilePaused: true });
            new Game.Tween(mover).to({ x: 10 }, 1).start();
            new Game.Tween(inner).to({ x: 10 }, 1).start();
        });
        Game.addToGameLoop(outside);
        new Game.Tween(other).to({ x: 10 }, 1).start();
        setScene(scene);
        run(4);
        scene.paused = true;
        run(20);
        expect(loop).toHaveBeenCalledTimes(4);
        expect(late).not.toHaveBeenCalled();
        expect(outside).toHaveBeenCalledTimes(24);
        expect(always).toHaveBeenCalledTimes(24);
        expect(other.x).toBe(10);
        for (const element of [mover, inner]) {
            expect(element.x).toBeCloseTo(4);
            expect(element.y).toBeCloseTo(0.4);
        }
        scene.paused = false;
        run(1);
        expect(late).toHaveBeenCalledTimes(1);
        for (const element of [mover, inner]) {
            expect(element.x).toBeCloseTo(5);
            expect(element.y).toBeCloseTo(0.5);
        }
    });

    test("in a callback stops the rest of that update", () => {
        const element = box();
        element.logicEnabled = true;
        element.logic = vi.fn();
        const scene = new Test((self) => {
            self.addElement(element);
            self.addToGameLoop(() => {
                self.paused = true;
            });
        });
        setScene(scene);
        run(1);
        expect(element.logic).not.toHaveBeenCalled();
    });

    test("stops collision events, and listeners still work", () => {
        const [one, two, outside] = [box(), box(), box()];
        const hits = vi.fn();
        for (const element of [one, two, outside]) {
            element.category = element.collidesWith = 1;
            element.addEventListener("collision", hits);
        }
        const key = vi.fn();
        const scene = new Test((self) => {
            self.addElement([one, new Game.Container({ children: two })]);
            self.listen(window, "keydown", key);
        });
        setScene(scene);
        run(1);
        expect(hits).toHaveBeenCalledTimes(2);
        Game.addElement(outside);
        scene.paused = true;
        run(3);
        window.dispatchEvent(new KeyboardEvent("keydown"));
        expect(hits).toHaveBeenCalledTimes(2);
        expect(key).toHaveBeenCalledTimes(1);
        scene.paused = false;
        run(1);
        expect(hits).toHaveBeenCalledTimes(8);
    });

    test("is still drawn", () => {
        const element = box();
        const draw = vi.spyOn(element, "draw");
        const scene = new Test((self) => self.addElement(element));
        setScene(scene);
        scene.paused = true;
        run(1);
        expect(draw).toHaveBeenCalled();
    });
});

test("listeners keep their options", () => {
    const button = document.createElement("button");
    const once = vi.fn();
    setScene(
        new Test((scene) =>
            scene.listen(button, "click", once, { once: true }),
        ),
    );
    button.click();
    button.click();
    expect(once).toHaveBeenCalledTimes(1);
});

test("resetting the game leaves the scene", async () => {
    const heard = vi.fn();
    const scene = new Test((self) => self.listen(window, "keydown", heard));
    setScene(scene);
    resetGame();
    window.dispatchEvent(new KeyboardEvent("keydown"));
    expect(getScene()).toBeNull();
    expect(scene.left).toBe(1);
    expect(heard).not.toHaveBeenCalled();
    stubCanvasContext();
});

test("initializing the game again keeps the scene and its callbacks", async () => {
    const loop = vi.fn();
    const scene = new Test((self) => self.addToGameLoop(loop));
    setScene(scene);
    await Game.init({
        container: document.body,
        width: 50,
        height: 50,
        startPaused: true,
    });
    run(1);
    expect(getScene()).toBe(scene);
    expect(loop).toHaveBeenCalledTimes(1);
});
