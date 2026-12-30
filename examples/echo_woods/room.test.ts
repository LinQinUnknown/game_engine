import { describe, expect, test } from "vitest";
import type * as Game from "../../source/index";
import { asciiMap } from "../../tests/tile_map";
import { BODY, IDLE, Room, type Keys, type RoomEvent } from "./room";

const keys = (...names: (keyof Keys)[]): Keys => ({
    ...IDLE,
    ...Object.fromEntries(names.map((name) => [name, true])),
});
const RIGHT = keys("right");
const LEFT = keys("left");
const JUMP = keys("jump");

function object(
    type: string,
    [x, y]: [number, number],
    [width, height]: [number, number] = [0, 0],
    name = type,
    properties: Game.TileProperties = {},
): Game.TileMapObject {
    return {
        name,
        type,
        layer: "objects",
        x,
        y,
        width,
        height,
        rotation: 0,
        properties,
    };
}

const FAR = object("gate", [-500, -500], [32, 64]);

/** A room with the start on the floor of line 6, `x` pixels from the left. */
function makeRoom(
    rows: string[],
    x: number,
    objects: Game.TileMapObject[] = [],
) {
    return new Room(
        asciiMap(rows, [object("start", [x, 6 * 32]), FAR, ...objects]),
    );
}

const SKY = Array<string>(6).fill("............");
const FLOOR = "############";
const flat = (x = 100) => makeRoom([...SKY, FLOOR], x);

function hold(room: Room, held: Keys, steps: number, echo: Keys = IDLE) {
    const events: RoomEvent[] = [];
    for (let step = 0; step < steps; step++)
        events.push(...room.step([held, echo]));
    return events;
}

const feet = ({ player }: Room) => player.y + BODY.height / 2;

/** How high above the floor of line 6 it gets. */
function highest(room: Room, press: number) {
    hold(room, IDLE, 5);
    let top = 0;
    for (let step = 0; step < 60; step++) {
        hold(room, step < press ? JUMP : IDLE, 1);
        top = Math.max(top, 6 * 32 - feet(room));
    }
    return top;
}

describe("moving", () => {
    test("starts with its feet at the start", () => {
        const room = flat();
        expect(room.player).toMatchObject({ x: 100, y: 6 * 32 - 22 });
        hold(room, IDLE, 3);
        expect(room.player).toMatchObject({ ground: "tile", standing: 3 });
        expect(feet(room)).toBe(6 * 32);
    });

    test("runs, and faces where it runs to", () => {
        const room = flat();
        hold(room, RIGHT, 10);
        expect(room.player.x).toBeCloseTo(132);
        expect(room.player.facing).toBe(1);
        hold(room, LEFT, 5);
        expect(room.player.x).toBeCloseTo(116);
        expect(room.player.facing).toBe(-1);
        hold(room, keys("left", "right"), 5);
        expect(room.player.x).toBeCloseTo(116);
    });

    test("jumps two tiles high and not three", () => {
        const height = highest(flat(), 60);
        expect(height).toBeGreaterThan(76);
        expect(height).toBeLessThan(90);
    });

    test("a short press jumps lower", () => {
        const height = highest(flat(), 3);
        expect(height).toBeGreaterThan(20);
        expect(height).toBeLessThan(50);
    });

    test("holding jump jumps once", () => {
        const room = flat();
        hold(room, IDLE, 2);
        const events = hold(room, JUMP, 120);
        expect(events).toEqual(["jump", "land"]);
    });

    test("bumps its head and falls right away", () => {
        const room = makeRoom([...SKY.slice(0, 4), FLOOR, SKY[0], FLOOR], 100);
        // no room to stand up in: 32 pixels are free, and it's 44 high
        expect(room.player.speedY).toBe(0);
        const low = makeRoom(
            [...SKY.slice(0, 3), FLOOR, ...SKY.slice(0, 2), FLOOR],
            100,
        );
        hold(low, IDLE, 2);
        hold(low, JUMP, 3);
        expect(low.player.y - BODY.height / 2).toBe(4 * 32);
        expect(low.player.speedY).toBeGreaterThanOrEqual(0);
    });

    const ledge = () => makeRoom([...SKY, "####........"], 100);

    test.each([
        [6, true],
        [7, false],
    ])("a jump %d steps after a ledge: %s", (steps, works) => {
        const room = ledge();
        hold(room, IDLE, 1);
        while (room.player.ground !== "none") hold(room, RIGHT, 1);
        hold(room, RIGHT, steps - 1);
        const events = hold(room, keys("right", "jump"), 1);
        expect(events.includes("jump")).toBe(works);
    });

    test.each([
        [6, true],
        [7, false],
    ])("a press %d steps before landing jumps: %s", (early, works) => {
        const drop = () => {
            const room = flat();
            hold(room, IDLE, 1);
            hold(room, JUMP, 4);
            return room;
        };
        const probe = drop();
        let steps = 0;
        while (probe.player.ground === "none") {
            hold(probe, IDLE, 1);
            steps++;
        }
        const room = drop();
        hold(room, IDLE, steps - early);
        const events = hold(room, JUMP, early + 1);
        expect(events.includes("jump")).toBe(works);
    });

    test("walks down a slope without leaving it", () => {
        const room = makeRoom([...SKY, "###\\........", "############"], 60);
        hold(room, IDLE, 2);
        for (let step = 0; step < 60; step++) {
            hold(room, RIGHT, 1);
            expect(room.player.ground).not.toBe("none");
        }
        expect(feet(room)).toBeCloseTo(7 * 32);
    });

    test("down drops through a one-way platform, and not through the floor", () => {
        const room = makeRoom([...SKY, "------------", SKY[0], FLOOR], 100);
        hold(room, IDLE, 20);
        expect(feet(room)).toBe(6 * 32);
        hold(room, keys("down"), 60);
        expect(feet(room)).toBe(8 * 32);
    });

    test("falling reports it once, and stays there", () => {
        const room = ledge();
        expect(
            hold(room, RIGHT, 200).filter((event) => event === "fall"),
        ).toHaveLength(1);
        const { x, y } = room.player;
        hold(room, RIGHT, 30);
        expect(room.player).toMatchObject({ x, y });
        expect(y - BODY.height / 2).toBeGreaterThan(7 * 32);
    });

    test("only the player finishes, at the gate", () => {
        const make = () =>
            new Room(
                asciiMap(
                    [...SKY, FLOOR],
                    [
                        object("start", [100, 192]),
                        object("gate", [200, 160], [32, 64]),
                    ],
                ),
            );
        const room = make();
        expect(hold(room, RIGHT, 60)).toEqual(["gate"]);
        expect(room.finished).toBe(true);
        const other = make();
        other.spawnEcho();
        expect(hold(other, IDLE, 60, RIGHT)).toEqual([]);
        expect(other.finished).toBe(false);
    });
});

describe("the echo", () => {
    test("repeats the player's path exactly", () => {
        const rows = [...SKY.slice(0, 5), "......--....", "##/###..####"];
        const room = makeRoom([...rows.slice(0, 6), "#####..#####"], 60);
        hold(room, IDLE, 10);
        const state = room.getState();
        const script = Array.from({ length: 90 }, (_, step) =>
            keys(
                ...(step < 55 ? (["right"] as const) : (["left"] as const)),
                ...(step % 30 > 8 && step % 30 < 20 ? (["jump"] as const) : []),
            ),
        );
        const path = script.map((held) => {
            hold(room, held, 1);
            return [room.player.x, room.player.y];
        });
        room.setState(state);
        room.spawnEcho();
        const again = script.map((held) => {
            hold(room, IDLE, 1, held);
            return [room.echo?.x, room.echo?.y];
        });
        expect(again).toEqual(path);
        expect(new Set(path.map(([, y]) => y)).size).toBeGreaterThan(10);
    });

    /** The player on top of the echo, which stands at `x`. */
    function riding(rows = [...SKY, FLOOR], x = 100) {
        const room = makeRoom(rows, x);
        hold(room, IDLE, 2);
        const state = room.getState();
        const { player } = state;
        room.setState({
            ...state,
            echo: { ...player },
            player: { ...player, y: player.y - BODY.height, ground: "echo" },
        });
        hold(room, IDLE, 1);
        expect(room.player.ground).toBe("echo");
        return room;
    }

    test("carries the player", () => {
        const room = riding();
        hold(room, IDLE, 20, RIGHT);
        expect(room.player.x).toBeCloseTo(164);
        expect(room.player.x).toBe(room.echo?.x);
        for (let step = 0; step < 60; step++) {
            hold(room, IDLE, 1, JUMP);
            expect(room.player.ground).toBe("echo");
            expect(feet(room)).toBeCloseTo((room.echo?.y ?? 0) - 22);
        }
    });

    test("is high enough to jump up three tiles from", () => {
        const wall = [
            ...SKY.slice(0, 3),
            ...Array<string>(3).fill(".....#######"),
            FLOOR,
        ];
        const room = riding(wall, 130);
        hold(room, keys("right", "jump"), 60);
        expect(feet(room)).toBe(3 * 32);
        const alone = makeRoom(wall, 130);
        hold(alone, IDLE, 2);
        hold(alone, keys("right", "jump"), 60);
        expect(feet(alone)).toBe(6 * 32);
    });

    test("doesn't push the player into a ceiling", () => {
        // 4 tiles are free, and the two are 88 pixels high
        const room = riding([SKY[0], FLOOR, ...SKY.slice(0, 4), FLOOR]);
        for (let step = 0; step < 60; step++) {
            hold(room, IDLE, 1, JUMP);
            expect(room.player.y - 22).toBeGreaterThanOrEqual(2 * 32);
        }
    });

    test("doesn't push the player into a wall", () => {
        // the wall only starts above the echo's head
        const room = riding(
            [...SKY.slice(0, 4), "......######", SKY[0], FLOOR],
            100,
        );
        hold(room, IDLE, 60, RIGHT);
        expect(room.player.x).toBeLessThanOrEqual(6 * 32 - 10);
    });

    test("that jumps under a falling player catches them", () => {
        for (let offset = 0; offset < 30; offset++) {
            const room = makeRoom([...SKY, FLOOR], 100);
            hold(room, IDLE, 2);
            const state = room.getState();
            room.setState({
                ...state,
                echo: { ...state.player },
                player: {
                    ...state.player,
                    y: state.player.y - 100 - offset,
                    ground: "none",
                    speedY: 8,
                },
            });
            for (let step = 0; step < 60; step++) {
                hold(room, IDLE, 1, JUMP);
                expect(feet(room)).toBeLessThanOrEqual(
                    (room.echo?.y ?? 0) - 22 + 0.001,
                );
            }
            expect(room.player.ground).toBe("echo");
        }
    });

    test.each([1, 2, 3, 4, 5])(
        "catches a player who jumps with it and lets go after %d steps",
        (steps) => {
            const room = riding();
            for (let step = 0; step < 80; step++) {
                hold(room, step < steps ? JUMP : IDLE, 1, JUMP);
                expect(feet(room)).toBeLessThanOrEqual(
                    (room.echo?.y ?? 0) - 22 + 0.001,
                );
            }
            expect(room.player.ground).toBe("echo");
        },
    );

    test("can be dropped through", () => {
        const room = riding();
        hold(room, keys("down"), 30);
        expect(room.player).toMatchObject({ ground: "tile", x: 100 });
    });

    test("isn't stopped or carried by the player", () => {
        const room = riding();
        const { player, echo } = room.getState();
        if (!echo) throw new Error("No echo.");
        room.setState({ ...room.getState(), player: echo, echo: player });
        hold(room, IDLE, 30);
        expect(room.echo?.y).toBe(room.player.y);
    });

    test("is gone when it falls out of the room", () => {
        const room = makeRoom([...SKY, "####........"], 100);
        hold(room, IDLE, 2);
        room.spawnEcho();
        const events = hold(room, IDLE, 200, RIGHT);
        expect(events).toEqual(["echoFall"]);
        expect(room.echo).toBeNull();
    });
});

describe("plates and doors", () => {
    const wall = [
        ...SKY.slice(0, 5).map(() => "........#..."),
        "........#...",
        FLOOR,
    ];
    const plate = (x: number, name = "plate", door = "door") =>
        object("plate", [x, 188], [32, 8], name, { door });
    const door = object("door", [8 * 32 + 16, 5 * 32], [32, 64], "door");
    const isClosed = ({ map }: Room) =>
        map.getTile("ground", 8, 4)?.collision === "solid" &&
        map.getTile("ground", 8, 5)?.collision === "solid";

    test("a door is open while its plate is held by the player", () => {
        const room = makeRoom(wall, 60, [plate(120), door]);
        expect(hold(room, IDLE, 3)).toEqual([]);
        expect(isClosed(room)).toBe(true);
        expect(hold(room, RIGHT, 18)).toEqual(["plate", "open"]);
        expect(room.isHeld("plate")).toBe(true);
        expect(room.isOpen("door")).toBe(true);
        expect(room.map.getTile("ground", 8, 4)).toBeNull();
        expect(room.map.getTile("ground", 8, 5)).toBeNull();
        expect(room.map.getTile("ground", 8, 3)?.collision).toBe("solid");
        expect(hold(room, RIGHT, 20)).toEqual(["close"]);
        expect(room.isHeld("plate")).toBe(false);
        expect(isClosed(room)).toBe(true);
    });

    test("a door is open while its plate is held by the echo", () => {
        const room = makeRoom(wall, 120, [plate(120), door]);
        hold(room, IDLE, 2);
        room.spawnEcho();
        expect(hold(room, RIGHT, 60)).toEqual([]);
        expect(room.isOpen("door")).toBe(true);
        expect(room.player.x).toBeGreaterThan(9 * 32);
    });

    test("a door with two plates needs both", () => {
        const room = makeRoom(wall, 120, [
            plate(120, "first"),
            plate(200, "second"),
            door,
        ]);
        expect(hold(room, IDLE, 2)).toEqual(["plate"]);
        expect(room.isOpen("door")).toBe(false);
        room.spawnEcho();
        expect(hold(room, RIGHT, 25)).toEqual(["plate", "open"]);
        expect(room.isOpen("door")).toBe(true);
    });

    test.each(["player", "echo"] as const)(
        "a door doesn't close on the %s",
        (who) => {
            const room = makeRoom(wall, 120, [plate(120), door]);
            hold(room, IDLE, 2);
            room.spawnEcho();
            const move = (other: Keys, held: Keys, steps: number) =>
                who === "player"
                    ? hold(room, held, steps, other)
                    : hold(room, other, steps, held);
            while ((room[who]?.x ?? 0) < 8 * 32 + 10) move(IDLE, RIGHT, 1);
            // the plate is let go
            expect(move(LEFT, IDLE, 40)).toEqual([]);
            expect(room.isHeld("plate")).toBe(false);
            expect(room.isOpen("door")).toBe(true);
            let steps = 0;
            while (room.isOpen("door") && steps++ < 60) {
                expect((room[who]?.x ?? 0) - 10).toBeLessThan(9 * 32);
                move(IDLE, RIGHT, 1);
            }
            expect(isClosed(room)).toBe(true);
            expect((room[who]?.x ?? 0) - 10).toBeLessThan(9 * 32 + 3.3);
        },
    );

    test("restoring a state restores the doors in the map", () => {
        const room = makeRoom(wall, 120, [plate(120), door]);
        const closed = room.getState();
        hold(room, IDLE, 2);
        const open = room.getState();
        room.setState(closed);
        expect(isClosed(room)).toBe(true);
        expect(room.isOpen("door")).toBe(false);
        room.setState(open);
        expect(room.map.getTile("ground", 8, 4)).toBeNull();
        expect(room.isHeld("plate")).toBe(true);
        expect(hold(room, IDLE, 1)).toEqual([]);
    });
});

describe("the state", () => {
    test("survives JSON", () => {
        const room = flat();
        hold(room, RIGHT, 5);
        room.spawnEcho();
        hold(room, keys("right", "jump"), 7, LEFT);
        const text = JSON.stringify(room.getState());
        const play = () => {
            const path = [];
            for (let step = 0; step < 30; step++) {
                hold(room, LEFT, 1, JUMP);
                path.push(room.getState());
            }
            return path;
        };
        const first = play();
        room.setState(JSON.parse(text));
        expect(play()).toEqual(first);
    });

    test("is a copy in both directions", () => {
        const room = flat();
        room.spawnEcho();
        const state = room.getState();
        const before = structuredClone(state);
        hold(room, RIGHT, 10, LEFT);
        expect(state).toEqual(before);
        room.setState(state);
        hold(room, RIGHT, 10, LEFT);
        expect(state).toEqual(before);
    });
});

describe("a map that's missing something", () => {
    const start = object("start", [100, 192]);
    const plate = (door: string, name = "a") =>
        object("plate", [50, 50], [32, 8], name, { door });
    const door = object("door", [80, 80], [32, 32], "wood");

    test.each<[string, Game.TileMapObject[], RegExp]>([
        ["a start", [FAR], /start/],
        ["a gate", [start], /gate/],
        [
            "the door of a plate",
            [start, FAR, plate("iron"), door],
            /"a".*"iron"/,
        ],
        [
            "different names for its plates",
            [start, FAR, plate("wood"), plate("wood"), door],
            /"a"/,
        ],
    ])("%s", (_name, objects, message) => {
        expect(() => new Room(asciiMap([...SKY, FLOOR], objects))).toThrow(
            message,
        );
    });
});
