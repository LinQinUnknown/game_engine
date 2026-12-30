import { describe, expect, test } from "vitest";
import type * as Game from "../../source/index";
import { asciiMap } from "../../tests/tile_map";
import { IDLE, Room, type Keys, type RoomEvent } from "./room";
import { Run, describeResult } from "./run";

const keys = (...names: (keyof Keys)[]): Keys => ({
    ...IDLE,
    ...Object.fromEntries(names.map((name) => [name, true])),
});
const RIGHT = keys("right");
const LEFT = keys("left");

const object = (type: string, x: number, y: number): Game.TileMapObject => ({
    name: type,
    type,
    layer: "objects",
    x,
    y,
    width: 0,
    height: 0,
    rotation: 0,
    properties: {},
});

/** The floor is the last line, with a start on it that's `x` pixels from the left. */
function makeRun(floor: string, x: number) {
    const rows = [...Array<string>(8).fill(".".repeat(floor.length)), floor];
    return new Run(
        new Room(
            asciiMap(rows, [
                object("start", x, 8 * 32),
                object("gate", -500, -500),
            ]),
        ),
    );
}

const LONG = "#".repeat(60);
const PIT = "############...###############"; // from 384 to 480

interface Spot {
    x: number;
    y: number;
}
const spot = (body: Spot | null) => body && [body.x, body.y];

/** Play some steps, and get where the player and the echo were after each of them. */
function play(run: Run, held: Keys | ((step: number) => Keys), steps: number) {
    const player: unknown[] = [];
    const echo: unknown[] = [];
    const events: RoomEvent[] = [];
    for (let step = 0; step < steps; step++) {
        events.push(
            ...run.update(
                typeof held === "function" ? held(step) : held,
                false,
            ),
        );
        player.push(spot(run.room.player));
        echo.push(spot(run.room.echo));
    }
    return { player, echo, events };
}

/** Hold the rewind key until this many steps are undone. It's let go in the next update. */
function rewind(run: Run, steps: number) {
    for (let step = 0; step < steps; step += 2) run.update(IDLE, true);
}

/** Runs to and fro, with jumps, always different. */
const wander = (step: number) =>
    keys(
        ...(step % 70 < 45 ? (["right"] as const) : (["left"] as const)),
        ...(step % 37 > 20 ? (["jump"] as const) : []),
    );

/** Play until the player falls out of the room. */
function fall(run: Run, held: Keys) {
    let steps = 0;
    while (!run.rewinding && steps++ < 300) play(run, held, 1);
    expect(run.rewinding).toBe(true);
}

/** Wait until the rewind after a fall is over. */
function waitForLedge(run: Run, held: Keys) {
    let updates = 0;
    while (run.rewinding && updates++ < 1000) run.update(held, false);
    expect(run.rewinding).toBe(false);
}

describe("rewinding", () => {
    test("shows the room as it was, two steps at a time", () => {
        const run = makeRun(LONG, 100);
        play(run, wander, 50);
        rewind(run, 40);
        const states = [run.room.getState()];
        for (let step = 0; step < 80; step++) {
            play(run, wander(step + 13), 1);
            states.push(run.room.getState());
        }
        for (let position = 78; position >= 2; position -= 2) {
            expect(run.update(IDLE, true)).toEqual([]);
            expect(run.rewinding).toBe(true);
            expect(run.room.getState()).toEqual(states[position]);
        }
    });

    test("with nothing recorded waits, and play goes on", () => {
        const run = makeRun(LONG, 100);
        rewind(run, 20);
        expect(run.rewinding).toBe(true);
        expect(run.secondsLeft).toBe(0);
        expect(run.room.player.x).toBe(100);
        play(run, RIGHT, 10);
        expect(run.rewinding).toBe(false);
        expect(run.room.player.x).toBeCloseTo(132);
        expect(run.room.echo).toBeNull();
        expect(run.rewinds).toBe(0);
    });

    test("goes back 10 seconds at most", () => {
        const run = makeRun(LONG, 100);
        const { player } = play(run, wander, 1000);
        expect(run.secondsLeft).toBe(10);
        rewind(run, 300);
        expect(run.secondsLeft).toBe(5);
        rewind(run, 500);
        expect(run.secondsLeft).toBe(0);
        expect(spot(run.room.player)).toEqual(player[399]);
        rewind(run, 20);
        expect(spot(run.room.player)).toEqual(player[399]);
        expect(play(run, IDLE, 600).echo).toEqual(player.slice(400));
    });

    test("forgets unreachable keys and can still branch, rewind and restart", () => {
        const run = makeRun(LONG, 100);
        for (let step = 0; step < 3600; step++) run.update(IDLE, false);
        expect(run["keys"]).toHaveLength(600);
        const { player } = play(run, wander, 120);
        rewind(run, 80);
        play(run, LEFT, 10);
        rewind(run, 50);
        expect(play(run, IDLE, 120).echo).toEqual(player);
        run.restart();
        expect(run["keys"]).toHaveLength(0);
        const next = play(run, RIGHT, 60);
        rewind(run, 60);
        expect(play(run, IDLE, 60).echo).toEqual(next.player);
    });

    test("counts how often the key was used", () => {
        const run = makeRun(LONG, 100);
        play(run, RIGHT, 100);
        rewind(run, 40);
        play(run, RIGHT, 40);
        rewind(run, 40);
        play(run, RIGHT, 1);
        expect(run.rewinds).toBe(2);
    });
});

describe("the echo", () => {
    test("of a rewind of a second repeats that second", () => {
        const run = makeRun(LONG, 100);
        play(run, wander, 100);
        const { player } = play(run, (step) => wander(step + 100), 60);
        rewind(run, 60);
        expect(run.room.echo).toBeNull();
        const { echo } = play(run, IDLE, 60);
        expect(echo).toEqual(player);
    });

    test("stays where its recording ends", () => {
        const run = makeRun(LONG, 100);
        const { player } = play(run, RIGHT, 60);
        rewind(run, 60);
        play(run, IDLE, 60);
        const { echo } = play(run, LEFT, 100);
        expect(new Set(echo.map((at) => String(at)))).toEqual(
            new Set([String(player[59])]),
        );
    });

    test("is replaced by the one of a second rewind", () => {
        const run = makeRun(LONG, 600);
        play(run, RIGHT, 60);
        rewind(run, 60);
        play(run, IDLE, 60);
        const { player } = play(run, LEFT, 60);
        rewind(run, 60);
        const { echo } = play(run, IDLE, 60);
        expect(echo).toEqual(player);
    });

    test("is kept by a tap under half a second, and goes on", () => {
        const make = () => {
            const run = makeRun(LONG, 100);
            play(run, wander, 200);
            rewind(run, 150);
            return run;
        };
        const { echo } = play(make(), RIGHT, 200);
        const run = make();
        play(run, RIGHT, 60);
        rewind(run, 28);
        const { x } = run.room.player;
        const after = [
            ...play(run, LEFT, 20).echo,
            ...play(run, IDLE, 148).echo,
        ];
        expect(after).toEqual(echo.slice(32));
        expect(run.room.player.x).toBeCloseTo(x - 64);
    });

    test("isn't made by a tap", () => {
        const run = makeRun(LONG, 100);
        play(run, RIGHT, 100);
        rewind(run, 28);
        play(run, IDLE, 1);
        expect(run.room.echo).toBeNull();
        expect(run.room.player.x).toBeCloseTo(100 + 72 * 3.2);
    });

    test("gets the whole run when a rewind goes on after an early release", () => {
        const run = makeRun(LONG, 100);
        const { player } = play(run, wander, 300);
        rewind(run, 100);
        play(run, LEFT, 20);
        rewind(run, 120);
        const { echo } = play(run, IDLE, 200);
        expect(echo).toEqual(player.slice(100));
        expect(run.rewinds).toBe(1);
    });

    test("isn't changed when only the moments after a release are undone", () => {
        const run = makeRun(LONG, 100);
        const { player } = play(run, wander, 300);
        rewind(run, 100);
        play(run, LEFT, 20);
        rewind(run, 10);
        const { echo } = play(run, IDLE, 90);
        expect(echo).toEqual(player.slice(210));
    });

    test("is made by two taps in a row that undo half a second together", () => {
        const run = makeRun(LONG, 100);
        const { player } = play(run, wander, 100);
        rewind(run, 20);
        play(run, IDLE, 4);
        rewind(run, 24);
        const { echo } = play(run, IDLE, 40);
        expect(echo).toEqual(player.slice(60));
    });
});

describe("a pit", () => {
    test("goes back to the ledge, without an echo", () => {
        const run = makeRun(PIT, 200);
        fall(run, RIGHT);
        waitForLedge(run, IDLE);
        expect(run.room.player.standing).toBeGreaterThanOrEqual(10);
        expect(run.room.player.x).toBeGreaterThan(384 - 10);
        expect(run.room.player.x).toBeLessThan(384 + 10);
        expect(run.room.echo).toBeNull();
        expect(run.rewinds).toBe(0);
    });

    test("keeps the echo, which goes on", () => {
        const make = () => {
            const run = makeRun(PIT, 300);
            play(run, LEFT, 60);
            rewind(run, 60);
            return run;
        };
        const { echo } = play(make(), IDLE, 200);
        const run = make();
        play(run, IDLE, 20);
        fall(run, RIGHT);
        waitForLedge(run, IDLE);
        const after = play(run, IDLE, 100).echo;
        expect(after[99]).toEqual(echo[199]);
        expect(echo).toContainEqual(after[0]);
    });

    /**
     * A run of 90 steps along the floor and a jump over the pit, undone up to the jump. Then the player lets go in the
     * air and falls. The echo's own run ends on the other side.
     */
    function releaseInTheAir() {
        const run = makeRun(PIT, 250);
        play(run, IDLE, 20);
        const jump = (step: number) =>
            step < 38 ? RIGHT : keys("right", "jump");
        const { player } = play(run, jump, 90);
        rewind(run, 34); // back to the air over the pit
        expect(run.room.player.ground).toBe("none");
        play(run, IDLE, 1);
        expect(run.room.echo).not.toBeNull();
        fall(run, IDLE);
        return { run, end: player[89] };
    }

    test("right after a release puts the echo back with a longer recording", () => {
        const { run, end } = releaseInTheAir();
        waitForLedge(run, IDLE);
        expect(run.room.player.ground).toBe("tile");
        expect(spot(run.room.echo)).toEqual(spot(run.room.player));
        expect(play(run, IDLE, 100).echo[99]).toEqual(end);
    });

    test("and a tap right after it keep the echo too", () => {
        const { run, end } = releaseInTheAir();
        waitForLedge(run, IDLE);
        play(run, IDLE, 4);
        rewind(run, 20);
        const { echo } = play(run, IDLE, 120);
        expect(echo[0]).not.toBeNull();
        expect(echo[119]).toEqual(end);
    });

    test("isn't walked into again by holding the key", () => {
        const run = makeRun(PIT, 200);
        fall(run, RIGHT);
        waitForLedge(run, RIGHT);
        const { x } = run.room.player;
        expect(play(run, RIGHT, 60).events).toEqual([]);
        expect(run.room.player.x).toBe(x);
        play(run, keys("right", "left"), 5); // another key works right away
        expect(run.room.player.x).toBeLessThan(x);
        play(run, IDLE, 1);
        const before = run.room.player.x;
        play(run, RIGHT, 3);
        expect(run.room.player.x).toBeGreaterThan(before);
    });

    test("doesn't go on rewinding with a key that was held into it", () => {
        const run = makeRun(PIT, 200);
        fall(run, RIGHT);
        while (run.room.player.standing < 10) run.update(IDLE, true);
        const { x } = run.room.player;
        for (let step = 0; step < 30; step++) run.update(IDLE, true);
        expect(run.rewinding).toBe(false);
        expect(run.room.player.x).toBe(x);
        play(run, IDLE, 1);
        rewind(run, 40);
        expect(run.room.player.x).toBeLessThan(x);
    });

    test("in the first steps of a room restarts it", () => {
        const run = makeRun(PIT, 380);
        const start = run.room.getState();
        fall(run, RIGHT);
        waitForLedge(run, RIGHT);
        expect(run.room.player).toMatchObject({ x: 380, y: start.player.y });
        expect(play(run, RIGHT, 60).events).toEqual([]);
        expect(run.room.player.x).toBe(380);
    });
});

test("restarting puts the room back, without an echo", () => {
    const run = makeRun(LONG, 100);
    const start = run.room.getState();
    play(run, wander, 100);
    rewind(run, 60);
    play(run, RIGHT, 10);
    run.restart();
    expect(run.room.getState()).toEqual(start);
    expect(run.secondsLeft).toBe(0);
    expect(run.rewinding).toBe(false);
    rewind(run, 4);
    play(run, RIGHT, 10);
    expect(run.room.echo).toBeNull();
    expect(run.room.player.x).toBeCloseTo(132);
});

test("a room that starts again goes on with the direction that's held, and not with the other keys", () => {
    const run = makeRun(LONG, 100);
    const held = keys("right", "jump");
    play(run, held, 100);
    run.restart();
    expect(play(run, held, 10).events).toEqual([]);
    expect(run.room.player.x).toBeCloseTo(132);
    play(run, RIGHT, 1);
    expect(play(run, held, 1).events).toEqual(["jump"]);
    play(run, RIGHT, 60);
    run.restart();
    for (let step = 0; step < 10; step++) run.update(RIGHT, true);
    expect(run.rewinding).toBe(false);
    expect(run.room.player.x).toBeCloseTo(132);
});

test.each([
    [0, 0, "0:00 · 0 rewinds"],
    [59 * 60 + 59, 1, "0:59 · 1 rewind"],
    [187 * 60, 12, "3:07 · 12 rewinds"],
    [3725 * 60, 2, "62:05 · 2 rewinds"],
])("describes %d steps and %d rewinds", (steps, rewinds, text) => {
    expect(describeResult(steps, rewinds)).toBe(text);
});
