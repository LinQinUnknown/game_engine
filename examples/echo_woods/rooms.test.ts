import { describe, expect, test } from "vitest";
import { parseTiledMap } from "../../source/tilemap/tiled";
import room1 from "../assets/echo_woods/room_1.json";
import room2 from "../assets/echo_woods/room_2.json";
import room3 from "../assets/echo_woods/room_3.json";
import tiles from "../assets/echo_woods/tiles.json";
import { BODY, IDLE, Room, type Keys, type RoomEvent } from "./room";
import { Run } from "./run";

interface Part {
    keys?: (keyof Keys)[];
    rewind?: true;
    /** With `rewind`, how many are undone. */
    steps: number;
}

const ROOMS = [room1, room2, room3];

function open(number: number) {
    return new Run(
        new Room(
            parseTiledMap(ROOMS[number - 1], {
                tileSets: { "tiles.json": tiles },
            }),
        ),
    );
}

function play(run: Run, script: Part[]) {
    const events: RoomEvent[] = [];
    for (const { keys = [], rewind = false, steps } of script) {
        const held = { ...IDLE };
        for (const name of keys) held[name] = true;
        const updates = rewind ? steps / 2 : steps;
        for (let update = 0; update < updates; update++)
            events.push(...run.update(held, rewind));
    }
    return events;
}

const right = (steps: number): Part => ({ keys: ["right"], steps });
const jump = (steps: number): Part => ({ keys: ["right", "jump"], steps });
const wait = (steps: number): Part => ({ steps });
const rewind = (steps: number): Part => ({ rewind: true, steps });

/** A way through each room. */
const SCRIPTS: Record<number, Part[]> = {
    // over the slopes and the pit, and up the two platforms
    1: [
        right(203),
        jump(35),
        right(5),
        jump(28),
        right(1),
        jump(28),
        right(1),
        jump(28),
        right(40),
    ],
    // to the plate, and the echo does it again while the player goes to the door
    2: [right(50), wait(30), rewind(80), right(210)],
    // to the wall, and up on the echo that waits there
    3: [
        right(120),
        rewind(120),
        wait(5),
        right(125),
        jump(40),
        right(1),
        jump(40),
        right(60),
    ],
};

test.each([1, 2, 3])("room %d can be finished", (number) => {
    const events = play(open(number), SCRIPTS[number]);
    expect(events).toContain("gate");
    expect(events).not.toContain("fall");
});

test.each([1, 2, 3])("room %d stays inside of its walls", (number) => {
    const { map, player } = open(number).room;
    expect(map.lines).toBe(12);
    expect(map.columns).toBeGreaterThanOrEqual(20);
    expect(map.columns).toBeLessThanOrEqual(40);
    for (let line = 0; line < map.lines; line++) {
        for (const column of [0, map.columns - 1])
            expect(map.getTile("ground", column, line)?.collision).toBe(
                "solid",
            );
    }
    const floor = map.getTileAt(
        "ground",
        player.x,
        player.y + BODY.height / 2 + 1,
    );
    expect(floor?.collision).toBe("solid");
});

describe("room 1", () => {
    test("has a pit that's too wide to walk over, and can be jumped", () => {
        expect(play(open(1), [right(300)])).toContain("fall");
        expect(play(open(1), [right(203), jump(60)])).not.toContain("fall");
    });

    test("has both kinds of slopes, up and down", () => {
        const { map } = open(1).room;
        const slopes = new Set<string>();
        for (const number of map.getLayer("ground").data) {
            const index = map.getLayer("ground").data.indexOf(number);
            const tile = map.getTile(
                "ground",
                index % map.columns,
                Math.floor(index / map.columns),
            );
            if (typeof tile?.collision === "object")
                slopes.add(`${tile.collision.left} ${tile.collision.right}`);
        }
        expect([...slopes].sort()).toEqual([
            "0 0.5",
            "0 1",
            "0.5 0",
            "0.5 1",
            "1 0",
            "1 0.5",
        ]);
    });
});

describe("room 2", () => {
    const doorOf = (run: Run) => run.room.doors[0];

    test("can't be finished without an echo", () => {
        const run = open(2);
        const events = play(run, [right(50), wait(30)]);
        expect(events).toEqual(["plate", "open"]);
        const left = doorOf(run).x - doorOf(run).width / 2;
        while (run.room.player.x < left - BODY.width / 2 - 3.2)
            play(run, [right(1)]);
        expect(run.room.isOpen(doorOf(run).name)).toBe(false);
        for (let step = 0; step < 300; step++) {
            play(run, [step % 45 < 30 ? jump(1) : right(1)]);
            expect(run.room.player.x).toBeLessThan(left);
        }
    });

    test("has its door at least five tiles away from the plate, and a wall above it", () => {
        const run = open(2);
        const door = doorOf(run);
        const [plate] = run.room.plates;
        expect(
            door.x - door.width / 2 - (plate.x + plate.width / 2),
        ).toBeGreaterThanOrEqual(5 * 32);
        const { map } = run.room;
        const { column } = map.toGrid(door.x, door.y);
        for (let line = 0; line < 10; line++)
            expect(map.getTile("ground", column, line)?.collision).toBe(
                "solid",
            );
    });
});

describe("room 3", () => {
    test("can't be finished without an echo", () => {
        const { gate } = open(3).room;
        const top = gate.y + gate.height / 2;
        let highest = Infinity;
        for (let early = 0; early <= 40; early++) {
            const run = open(3);
            play(run, [right(120 - early)]);
            for (let step = 0; step < 200; step++) {
                play(run, [step % 45 < 40 ? jump(1) : right(1)]);
                highest = Math.min(
                    highest,
                    run.room.player.y + BODY.height / 2,
                );
            }
        }
        expect(highest).toBeGreaterThan(top);
    });
});
