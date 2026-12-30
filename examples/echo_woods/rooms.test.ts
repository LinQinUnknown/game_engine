import { describe, expect, test } from "vitest";
import { parseTiledMap } from "../../source/tilemap/tiled";
import room1 from "../assets/echo_woods/room_1.json";
import room2 from "../assets/echo_woods/room_2.json";
import room3 from "../assets/echo_woods/room_3.json";
import room4 from "../assets/echo_woods/room_4.json";
import room5 from "../assets/echo_woods/room_5.json";
import tiles from "../assets/echo_woods/tiles.json";
import { BODY, IDLE, Room, type Keys, type RoomEvent } from "./room";
import { Run } from "./run";

interface Part {
    keys?: (keyof Keys)[];
    rewind?: true;
    /** With `rewind`, how many are undone. */
    steps: number;
}

const ROOMS = [room1, room2, room3, room4, room5];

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

const left = (steps: number): Part => ({ keys: ["left"], steps });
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
    // the echo holds the first plate until the player is between the doors, and goes to the second one
    4: [
        right(40),
        wait(80),
        left(75),
        wait(10),
        rewind(206),
        right(125),
        wait(90),
        right(120),
    ],
    // the echo is a step on the first plate, until the player is between the doors, and goes to the second one
    5: [
        right(65),
        wait(160),
        left(95),
        wait(10),
        rewind(330),
        right(75),
        jump(40),
        right(1),
        jump(40),
        right(40),
        wait(120),
        right(160),
    ],
};

test.each([1, 2, 3, 4, 5])("room %d can be finished", (number) => {
    const events = play(open(number), SCRIPTS[number]);
    expect(events).toContain("gate");
    expect(events).not.toContain("fall");
});

test.each([1, 2, 3, 4, 5])("room %d stays inside of its walls", (number) => {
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

/** Where the player ends: in front of a door, if it stops them there. */
const stoppedBy = ({ room }: Run) =>
    room.doors.find(
        ({ x, width }) =>
            Math.abs(x - (width + BODY.width) / 2 - room.player.x) < 0.01,
    )?.name;

describe("room 4", () => {
    test.each<[string, Part[], string]>([
        [
            "that only holds the first plate",
            [right(40), wait(80), rewind(120), right(400)],
            "door 2",
        ],
        [
            "that only holds the second plate",
            [left(30), wait(80), rewind(110), right(400)],
            "door 1",
        ],
        [
            "for each plate, one after the other",
            [
                right(40),
                wait(40),
                rewind(80),
                right(125),
                wait(40),
                left(170),
                wait(40),
                rewind(230), // between the doors again
                wait(200),
                right(200),
            ],
            "door 2",
        ],
    ])("can't be finished with an echo %s", (_name, script, door) => {
        const run = open(4);
        expect(play(run, script)).not.toContain("gate");
        expect(run.room.echo).not.toBeNull();
        expect(stoppedBy(run)).toBe(door);
    });
});

describe("room 5", () => {
    const climb = [right(75), jump(40), right(1), jump(40)];

    test.each<[string, Part[], string]>([
        [
            "that's only a step",
            [right(65), wait(60), rewind(126), ...climb, right(400)],
            "door 2",
        ],
        [
            "for each job, one after the other",
            [
                right(65),
                wait(60),
                rewind(126),
                ...climb,
                right(50),
                wait(40),
                left(170),
                wait(30),
                rewind(210), // on the ledge again
                wait(250),
                right(200),
            ],
            "door 2",
        ],
    ])("can't be finished with an echo %s", (_name, script, door) => {
        const run = open(5);
        expect(play(run, script)).not.toContain("gate");
        expect(run.room.echo).not.toBeNull();
        expect(stoppedBy(run)).toBe(door);
    });

    test("can't be finished with an echo that only holds the second plate", () => {
        const run = open(5);
        play(run, [left(32), wait(60), rewind(92)]);
        let highest = Infinity;
        for (let step = 0; step < 400; step++) {
            play(run, [step % 45 < 40 ? jump(1) : right(1)]);
            highest = Math.min(highest, run.room.player.y + BODY.height / 2);
        }
        expect(run.room.isHeld("plate 2")).toBe(true);
        expect(highest).toBeGreaterThan(7 * 32);
    });
});
