import { describe, expect, test } from "vitest";
import { asciiMap } from "../../tests/tile_map";
import { seededRandom } from "../random";
import { Rectangle } from "../rectangle";
import {
    moveBox,
    type MoveBoxArgs,
    type MoveBoxResult,
    type ObstacleBox,
} from "./move_box";
import { TileMap } from "./tile_map";

const SIZE = { width: 20, height: 44 };

/** Move a box of 20 x 44 pixels from a position. */
function move(
    map: TileMap,
    [x, y]: [number, number],
    [dx, dy]: [number, number],
    options?: Partial<MoveBoxArgs>,
) {
    return moveBox({
        map,
        layers: "ground",
        box: { x, y, ...SIZE },
        dx,
        dy,
        ...options,
    });
}

// the top of the floor is at 96
const floor = asciiMap(["........", "........", "........", "########"]);
// from 96 to 128
const wall = asciiMap(["...#....", "...#....", "...#....", "########"]);
// a one-way tile with its top at 64, above a floor at 128
const ledge = asciiMap(["....", "....", "-...", "....", "####"]);
const ceiling = asciiMap(["####", "....", "...."]);

describe("tiles", () => {
    test.each<
        [
            string,
            TileMap,
            [number, number],
            [number, number],
            Partial<MoveBoxResult>,
        ]
    >([
        [
            "lands on the floor",
            floor,
            [48, 60],
            [0, 20],
            { x: 48, y: 74, ground: "tile" },
        ],
        [
            "doesn't fall through the floor in one big step",
            floor,
            [48, 0],
            [0, 1000],
            { y: 74, ground: "tile" },
        ],
        [
            "stops at a wall",
            wall,
            [50, 74],
            [60, 0],
            { x: 86, right: true, left: false },
        ],
        [
            "stops at a wall on its left",
            wall,
            [160, 74],
            [-60, 0],
            { x: 138, left: true, right: false },
        ],
        [
            "doesn't pass a wall in one big step",
            wall,
            [50, 74],
            [1000, 0],
            { x: 86, right: true },
        ],
        [
            "hits its head",
            ceiling,
            [48, 60],
            [0, -20],
            { y: 54, top: true, ground: null },
        ],
        [
            "jumps up through a one-way tile",
            ledge,
            [16, 106],
            [0, -70],
            { y: 36, top: false },
        ],
        [
            "lands on a one-way tile",
            ledge,
            [16, 36],
            [0, 30],
            { y: 42, ground: "tile" },
        ],
        [
            "falls from inside of a one-way tile",
            ledge,
            [16, 46],
            [0, 30],
            { y: 76, ground: null },
        ],
        [
            "passes a one-way tile sideways",
            ledge,
            [60, 64],
            [-40, 0],
            { x: 20, left: false },
        ],
        [
            "falls outside of the map",
            floor,
            [-50, 10],
            [0, 40],
            { y: 50, ground: null },
        ],
        [
            "can't go deeper into a wall",
            wall,
            [90, 74],
            [5, 0],
            { x: 90, right: true },
        ],
        [
            "can leave a wall it's in",
            wall,
            [90, 74],
            [-5, 0],
            { x: 85, left: false },
        ],
    ])("%s", (_name, map, from, by, expected) => {
        expect(move(map, from, by)).toMatchObject(expected);
    });

    test("drops through a one-way tile, and not through the floor", () => {
        const options = { dropThrough: true };
        expect(move(ledge, [16, 42], [0, 5], options)).toMatchObject({
            y: 47,
            ground: null,
        });
        expect(move(ledge, [16, 100], [0, 50], options)).toMatchObject({
            y: 106,
            ground: "tile",
        });
    });

    test.each([0.5, 3.2, 7, 31])(
        "walks over the seams of a flat floor at %d pixels per step",
        (dx) => {
            let x = 16;
            let y = 74;
            while (x + dx <= 240) {
                const result = move(floor, [x, y], [dx, 0.5]);
                expect(result).toMatchObject({
                    y: 74,
                    right: false,
                    ground: "tile",
                });
                expect(result.x).toBeCloseTo(x + dx, 9);
                ({ x, y } = result);
            }
        },
    );

    test("slides down along a wall without standing on it", () => {
        const tall = asciiMap(["...#", "...#", "...#", "...#", "...#"]);
        let y = 30;
        for (let step = 0; step < 10; step++) {
            const result = move(tall, [86, y], [3, 5]);
            expect(result).toMatchObject({ x: 86, right: true, ground: null });
            y = result.y;
        }
        expect(y).toBe(80);
    });

    test("collides with all the given layers", () => {
        const map = new TileMap({
            ...pick(floor),
            layers: [
                floor.getLayer("ground"),
                { name: "walls", data: wall.getLayer("ground").data },
            ],
        });
        expect(
            move(map, [50, 74], [60, 1], { layers: ["ground"] }),
        ).toMatchObject({ x: 110, y: 74 });
        expect(
            move(map, [50, 74], [60, 1], { layers: ["ground", "walls"] }),
        ).toMatchObject({ x: 86, y: 74, right: true });
    });

    test("refuses a layer with an offset", () => {
        const map = new TileMap({
            ...pick(floor),
            layers: [{ ...floor.getLayer("ground"), y: 8 }],
        });
        expect(() => move(map, [50, 74], [1, 0])).toThrow(/"ground".*offset/);
    });

    test("only gives a result, and changes nothing", () => {
        const before = [...floor.getLayer("ground").data];
        const args = Object.freeze({
            map: floor,
            layers: "ground",
            box: Object.freeze({ x: 48, y: 60, ...SIZE }),
            dx: 4,
            dy: 20,
            boxes: Object.freeze([
                Object.freeze({ x: 200, y: 74, ...SIZE, oneWay: true }),
            ]),
        });
        expect(moveBox(args)).toEqual(moveBox(args));
        expect(floor.getLayer("ground").data).toEqual(before);
    });
});

describe("movement limits", () => {
    function setup() {
        // Interrupt a runaway step or tile scan even if the input checks regress.
        let reads = 0;
        function check() {
            if (++reads > 256) throw new Error("Too many reads on a 1x1 map");
        }
        const map = asciiMap(["."]);
        map.getTile = () => {
            check();
            return null;
        };
        const box = {
            get x() {
                check();
                return 16;
            },
            y: 16,
            width: 16,
            height: 16,
        };
        return { map, layers: "ground", box, dx: 0, dy: 0 };
    }

    test.each([
        { dx: Infinity },
        { dy: -Infinity },
        { snap: Infinity },
        { dx: NaN },
        { dy: Number.MAX_VALUE },
        { dx: 1e12 },
    ])("refuses a move it can't split into steps, %o", (change) => {
        const args = setup();
        expect(() => moveBox({ ...args, ...change })).toThrow(RangeError);
    });

    test("refuses non-finite coordinates, sizes and lift movement", () => {
        const args = setup();
        const { box } = args;
        expect(() => moveBox({ ...args, box: { ...box, y: NaN } })).toThrow(
            RangeError,
        );
        expect(() =>
            moveBox({ ...args, box: { ...box, width: Infinity } }),
        ).toThrow(RangeError);
        expect(() =>
            moveBox({ ...args, boxes: [{ ...box, dy: -Infinity }] }),
        ).toThrow(RangeError);
    });

    test("a long snap finds a box below the map without scanning past the map", () => {
        const ground = { x: 16, y: 1008, width: 32, height: 16 };
        const result = moveBox({
            ...setup(),
            boxes: [ground],
            snap: Number.MAX_VALUE,
        });
        expect(result.ground).toBe(ground);
        expect(result.y).toBe(992);
    });

    test("a lift can carry a wide box beyond the map without scanning empty space", () => {
        const args = setup();
        const lift = { x: 16, y: -99968, width: 32, height: 16, dy: -100000 };
        const box = { ...args.box, width: 100000 };
        const result = moveBox({ ...args, box, boxes: [lift] });
        expect(result.ground).toBe(lift);
        expect(result.y).toBe(-99984);
    });
});

describe("other boxes", () => {
    const solid = { x: 48, y: 74, ...SIZE }; // its top is at 52
    const oneWay = { ...solid, oneWay: true };

    test("lands on a one-way box, and says which one", () => {
        const boxes = [{ ...oneWay, x: 200 }, oneWay];
        const result = move(floor, [48, 20], [0, 20], { boxes });
        expect(result.y).toBe(30);
        expect(result.ground).toBe(oneWay);
    });

    test("walks through a one-way box and jumps up through it", () => {
        const boxes = [oneWay];
        expect(move(floor, [20, 74], [60, 0], { boxes })).toMatchObject({
            x: 80,
            right: false,
        });
        expect(move(floor, [48, 74], [0, -40], { boxes })).toMatchObject({
            y: 34,
            top: false,
        });
    });

    test("drops through a one-way box", () => {
        expect(
            move(floor, [48, 30], [0, 6], {
                boxes: [oneWay],
                dropThrough: true,
            }),
        ).toMatchObject({ y: 36, ground: null });
    });

    test.each([0, -1, 1])(
        "falling past a ledge doesn't snap back onto it (dy of the ledge %d)",
        (dy) => {
            // The feet cross y=32 well before the right side reaches x=64.
            const box = { x: 16, y: 16, width: 16, height: 16 };
            const ledge = {
                x: 80,
                y: 48,
                width: 32,
                height: 32,
                oneWay: true,
                dy,
            };
            const map = asciiMap([".....", "..-..", ".....", "....."]);
            const args = { layers: "ground", box, dx: 64, dy: 64 };
            const asTile = moveBox({ map, ...args });
            expect(asTile).toMatchObject({ x: 80, y: 80, ground: null });
            expect(
                moveBox({ map: asciiMap(["....."]), ...args, boxes: [ledge] }),
            ).toEqual(asTile);
        },
    );

    test("stops at each side of a solid box", () => {
        const boxes = [solid];
        expect(move(floor, [20, 74], [60, 0], { boxes })).toMatchObject({
            x: 28,
            right: true,
        });
        expect(move(floor, [90, 74], [-60, 0], { boxes })).toMatchObject({
            x: 68,
            left: true,
        });
        const above = move(floor, [48, 20], [0, 20], { boxes });
        expect(above).toMatchObject({ y: 30 });
        expect(above.ground).toBe(solid);
        const high = [{ ...solid, y: 0 }]; // its bottom is at 22
        expect(move(floor, [48, 60], [0, -30], { boxes: high })).toMatchObject({
            y: 44,
            top: true,
        });
    });

    test("a tile and a box at the same height give the tile", () => {
        const level = { x: 60, y: 118, ...SIZE, oneWay: true }; // its top is at 96
        expect(
            move(floor, [48, 70], [0, 20], { boxes: [level] }),
        ).toMatchObject({ y: 74, ground: "tile" });
    });

    test("a box that has risen past its feet in this step catches it", () => {
        const rising = { ...oneWay, y: 64, dy: -10 }; // its top went from 52 to 42
        const caught = move(floor, [48, 28], [0, 2], { boxes: [rising] });
        expect(caught.y).toBe(20);
        expect(caught.ground).toBe(rising);
        const still = { ...rising, dy: 0 };
        expect(move(floor, [48, 28], [0, 2], { boxes: [still] })).toMatchObject(
            { y: 30, ground: null },
        );
    });

    test.each([-3, 3])(
        "walks %d pixels along a solid lift as it rises",
        (dx) => {
            // The top rose from 80 to 79. Its rider's feet are still at 80.
            const lift = { x: 80, y: 89, width: 64, height: 20, dy: -1 };
            expect(
                move(floor, [80, 58], [dx, 0.5], { boxes: [lift] }),
            ).toMatchObject({
                x: 80 + dx,
                y: 57,
                right: false,
                left: false,
                ground: lift,
            });
            // The side still stops someone who wasn't standing on it.
            const x = dx > 0 ? 38 : 122;
            expect(
                move(floor, [x, 58], [dx, 0.5], { boxes: [lift] }),
            ).toMatchObject({
                x,
                right: dx > 0,
                left: dx < 0,
                ground: null,
            });
        },
    );

    test.each([-3, 3])(
        "walks %d pixels from a solid lift to the one beside it as both rise",
        (dx) => {
            const side = Math.sign(dx);
            const lift = { x: 80, y: 89, width: 32, height: 20, dy: -1 };
            const beside = { ...lift, x: 80 + side * 32 };
            expect(
                move(floor, [80 + side * 5, 58], [dx, 0.5], {
                    boxes: [lift, beside],
                }),
            ).toMatchObject({
                x: 80 + side * 5 + dx,
                y: 57,
                right: false,
                left: false,
            });
        },
    );

    test.each([0, 0.5])(
        "a lift takes a crate along, and somebody who's %d pixels above it",
        (gap) => {
            const lift = { x: 80, y: 89, width: 64, height: 20, dy: -1 }; // its top rose from 80 to 79
            const crate = { x: 80, y: 64, width: 32, height: 32 }; // from 48 to 80
            const rider = { ...SIZE, x: 80, y: 26 - gap, dy: 0 };
            expect(
                moveBox({
                    map: floor,
                    layers: "ground",
                    box: crate,
                    dx: 0,
                    dy: 0.5,
                    boxes: [lift, rider],
                }),
            ).toMatchObject({ y: 63, ground: lift });
            // the one on top moves after it
            const raised = { ...crate, y: 63, dy: -1 };
            expect(
                move(floor, [80, rider.y], [0, 0.5], {
                    boxes: [lift, raised],
                }),
            ).toMatchObject({ y: 25, ground: raised });
        },
    );

    test.each([0.5, -1])(
        "a lift can't carry a box through another solid box (dy %d)",
        (dy) => {
            const lift = {
                x: 80,
                y: 84,
                width: 64,
                height: 20,
                dy: -6,
                oneWay: true,
            };
            const roof = { x: 80, y: 26, width: 64, height: 20 }; // right above its head
            const under = move(floor, [80, 58], [0, dy], {
                boxes: [roof, lift],
            });
            expect(under.y - SIZE.height / 2).toBeGreaterThanOrEqual(36);
            const through = move(floor, [80, 58], [0, dy], {
                boxes: [lift, { ...roof, oneWay: true }],
            });
            expect(through).toMatchObject({ y: 52, ground: lift });
        },
    );

    test.each([
        [-3, true],
        [3, true],
        [-3, false],
        [3, false],
    ])(
        "walks %d pixels on a rising lift with a wider crate on its head (one-way lift: %s)",
        (dx, oneWay) => {
            const lift = { x: 80, y: 89, width: 120, height: 20, dy: -1 }; // its top rose from 80 to 79
            const crate = { x: 80, y: 20, width: 32, height: 32, dy: 0 }; // from 4 to 36
            expect(
                move(floor, [80, 58], [dx, 0.5], {
                    boxes: [{ ...lift, oneWay }, crate],
                }),
            ).toMatchObject({ x: 80 + dx, y: 57, left: false, right: false });
        },
    );

    test.each([-3, 3])(
        "walks %d pixels out from under a solid box that came down on its head",
        (dx) => {
            const crusher = { x: 80, y: 30, width: 64, height: 20, dy: 1 }; // from 20 to 40
            expect(
                move(floor, [80, 58], [dx, 0.5], { boxes: [crusher] }),
            ).toMatchObject({ x: 80 + dx, left: false, right: false });
        },
    );

    test.each([
        [1, undefined],
        [1, 0],
        [15, undefined], // it never moves up or down, so it can't have come from above
    ])(
        "a solid box that's %d pixels in its side stops its head, but not a jump (dy %s)",
        (depth, dy) => {
            // It's 8 pixels in its head.
            const boxes = [
                { x: 122 - depth, y: 34, width: 64, height: 20, dy },
            ];
            const run = (dx: number, dy: number) =>
                move(floor, [80, 58], [dx, dy], { boxes });
            expect(run(3, 0.5)).toMatchObject({ x: 80, right: true });
            expect(run(-3, 0.5)).toMatchObject({ x: 77, left: false });
            expect(run(0, -8)).toMatchObject({ y: 50, top: false });
        },
    );

    test("can't jump through a solid box that came down on its head", () => {
        const roof = { x: 80, y: 26, width: 64, height: 20, dy: 1 }; // from 16 to 36
        expect(move(floor, [80, 57], [0, -8], { boxes: [roof] })).toMatchObject(
            { y: 57, top: true },
        );
    });

    test("follows a descending box by moving with it or snapping to it", () => {
        const sinking = { ...SIZE, x: 100, y: 64, dy: 10, oneWay: true }; // its top went from 32 to 42
        const result = move(floor, [100, 42 - 22], [0, 0.5], {
            boxes: [sinking],
        });
        expect(result).toMatchObject({ y: 20, ground: sinking });
        expect(
            move(floor, [100, 32 - 22], [0, 0.5], { boxes: [sinking] }),
        ).toMatchObject({ y: 10.5, ground: null });
        expect(
            move(floor, [100, 32 - 22], [0, 0.5], {
                boxes: [sinking],
                snap: 10,
            }),
        ).toMatchObject({ y: 20, ground: sinking });
    });

    test("a lift beside a ramp can't raise the rider through its underside", () => {
        const map = asciiMap(["....", "./..", "....", "...."]);
        const box = { x: 36, y: 68, width: 16, height: 8 };
        // Only the rider reaches under the ramp. The lift's top rises from 72 to 60.
        const lift = { x: 16, y: 64, width: 32, height: 8, dy: -12 };
        const args = { map, layers: "ground", box, dx: 0 };
        expect(moveBox({ ...args, dy: -12 })).toMatchObject({
            top: true,
            y: 68,
        });
        const moved = moveBox({ ...args, dy: 0.5, boxes: [lift] });
        expect(moved.y - box.height / 2).toBeGreaterThanOrEqual(64);
    });

    test("a solid lift rising past the rider's center is still below a jump", () => {
        const box = { x: 48, y: 40, width: 8, height: 8 };
        const lift = { x: 48, y: 36, width: 64, height: 8, dy: -12 }; // top from 44 to 32
        const jump = (dy: number) =>
            moveBox({
                map: floor,
                layers: "ground",
                box,
                dx: 0,
                dy,
                boxes: [lift],
            });
        expect(jump(-16)).toMatchObject({ y: 24, ground: null, top: false });
        expect(jump(-8)).toMatchObject({ y: 28, ground: lift, top: false });
    });

    test.each([
        ["one-way", true],
        ["solid", false],
    ])("a rising %s box doesn't push it into a ceiling", (_name, oneWay) => {
        // the ceiling ends at 32, and the box would lift it from 76 to 70
        const rising = { ...SIZE, x: 60, y: 92, dy: -10, oneWay };
        const under = move(ceiling, [60, 54], [0, 0.5], { boxes: [rising] });
        expect(under.y - 22).toBeGreaterThanOrEqual(32);
        // with enough room, it does lift it
        const lower = { ...rising, y: 192 };
        expect(
            move(ceiling, [60, 154], [0, 0.5], { boxes: [lower] }),
        ).toMatchObject({ y: 148, ground: lower });
    });

    test.each([
        ["one-way", true],
        ["solid", false],
    ])("a %s box that rises faster takes it along", (_name, oneWay) => {
        const rising = { ...SIZE, x: 100, y: 70, dy: -10, oneWay }; // its top went from 58 to 48
        const boxes = [rising];
        expect(move(floor, [100, 34], [0, -3], { boxes })).toMatchObject({
            y: 26,
            ground: rising,
        });
        // it's still higher
        expect(move(floor, [100, 34], [0, -12], { boxes })).toMatchObject({
            y: 22,
            ground: null,
        });
    });

    test("a one-way box that rises faster doesn't take it along from below, or when it drops through", () => {
        const boxes = [{ ...SIZE, x: 100, y: 70, dy: -10, oneWay: true }];
        expect(move(floor, [100, 48], [0, -3], { boxes })).toMatchObject({
            y: 45,
            ground: null,
        });
        expect(
            move(floor, [100, 34], [0, -3], { boxes, dropThrough: true }),
        ).toMatchObject({ y: 31, ground: null });
    });

    test("a small box lands on another one over a slope", () => {
        const map = asciiMap(["....", "./..", "####"]);
        const below = { x: 40, y: 52, width: 12, height: 8 }; // its top is at 48
        const result = moveBox({
            map,
            layers: "ground",
            box: { x: 40, y: 40, width: 12, height: 12 },
            dx: 0,
            dy: 4,
            boxes: [below],
        });
        expect(result).toMatchObject({ y: 42, ground: below });
    });
});

describe("slopes", () => {
    // a floor at 96 that goes up to 64, from x 64 to 96
    const steep = asciiMap(["........", "........", "../#####", "########"]);
    // the same from x 64 to 128
    const gentle = asciiMap(["........", "........", "..ab####", "########"]);
    // a floor at 160 that goes up to the top of the map, from x 96 on
    const hill = asciiMap([
        "......./",
        "....../#",
        "...../##",
        "..../###",
        ".../####",
        "########",
    ]);

    test.each<
        [
            string,
            TileMap,
            [number, number],
            [number, number],
            Partial<MoveBoxResult>,
        ]
    >([
        [
            "lands on a slope",
            steep,
            [80, 50],
            [0, 20],
            { x: 80, y: 58, ground: "slope" },
        ],
        [
            "doesn't fall through a slope in one big step",
            steep,
            [80, 0],
            [0, 500],
            { y: 58, ground: "slope" },
        ],
        [
            "lands where two slopes join",
            gentle,
            [96, 50],
            [0, 20],
            { y: 58, ground: "slope" },
        ],
        [
            "stops at the tall side of a slope",
            asciiMap(["........", "........", "..../...", "########"]),
            [200, 74],
            [-60, 0],
            { x: 170, left: true },
        ],
        [
            "stops at the half as tall side of a gentle slope",
            asciiMap(["........", "........", "...b####", "########"]),
            [50, 74],
            [40, 0],
            { x: 86, right: true },
        ],
        [
            "hits its head on the bottom of a slope",
            asciiMap(["....", "./..", "....", "...."]),
            [48, 100],
            [0, -30],
            { y: 86, top: true },
        ],
        [
            "stops at a wall that stands on the end of a slope",
            asciiMap([".....#..", ".....#..", "../#####", "########"]),
            [100, 42],
            [100, 0],
            { x: 150, right: true },
        ],
    ])("%s", (_name, map, from, by, expected) => {
        expect(move(map, from, by)).toMatchObject(expected);
    });

    /** Walk in steps of 3.2 pixels, and get each result. */
    function walk(
        map: TileMap,
        [x, y]: [number, number],
        direction: 1 | -1,
        snap = 4,
        steps = 60,
    ) {
        const results = [];
        for (let step = 0; step < steps; step++) {
            const result = move(map, [x, y], [direction * 3.2, 0.5], { snap });
            results.push(result);
            ({ x, y } = result);
        }
        return results;
    }

    const heights = (results: MoveBoxResult[]) => results.map(({ y }) => y);

    test.each([
        ["steep", steep, 1],
        ["gentle", gentle, 1],
        [
            "steep, mirrored",
            asciiMap(["........", "........", "#####\\..", "########"]),
            -1,
        ],
    ] as const)(
        "walks up and down a slope without leaving it: %s",
        (_name, map, direction) => {
            const [low, high] = direction > 0 ? [30, 222] : [226, 34];
            const up = walk(map, [low, 74], direction);
            const down = walk(map, [high, 42], direction > 0 ? -1 : 1);

            for (const { left, right, ground } of [...up, ...down]) {
                expect({ left, right }).toEqual({ left: false, right: false });
                expect(ground).not.toBeNull();
            }
            expect(up.at(-1)?.x).toBeCloseTo(high);
            expect(up.at(-1)?.y).toBeCloseTo(42);
            expect(heights(up)).toEqual(heights(up).sort((a, b) => b - a));
            expect(down.at(-1)?.x).toBeCloseTo(low);
            expect(down.at(-1)?.y).toBeCloseTo(74);
            expect(heights(down)).toEqual(heights(down).sort((a, b) => a - b));
            expect(up.some(({ ground }) => ground === "slope")).toBe(true);
        },
    );

    test.each([
        ["a fixed box", {}],
        ["a lift at rest", { dy: 0 }],
        ["a one-way box", { oneWay: true }],
    ] as const)(
        "walks between a slope and %s without losing the floor",
        (_, options) => {
            const block = { x: 80, y: 48, width: 32, height: 32, ...options };
            for (const direction of [1, -1]) {
                const map = asciiMap([
                    ".....",
                    direction > 0 ? "./..." : "...\\.",
                    "#####",
                ]);
                const box = {
                    x: 80 - direction * 18,
                    y: 18,
                    width: 16,
                    height: 32,
                };
                const step = (dx: number) => {
                    const result = moveBox({
                        map,
                        layers: "ground",
                        box,
                        dx: direction * dx,
                        dy: 0.5,
                        snap: 5,
                        boxes: [block],
                    });
                    expect(result.x).toBe(box.x + direction * dx);
                    expect(result.left || result.right).toBe(false);
                    box.x = result.x;
                    box.y = result.y;
                    return result;
                };
                expect(step(4)).toMatchObject({ y: 16, ground: block });
                expect(step(4)).toMatchObject({ y: 16, ground: block });
                expect(step(-4)).toMatchObject({ y: 16, ground: block });
                expect(step(-4)).toMatchObject({ y: 18, ground: "slope" });
                expect(step(-4)).toMatchObject({ y: 22, ground: "slope" });
            }
        },
    );

    test("finishes climbing a half-height ramp onto a box", () => {
        const map = asciiMap([".....", ".a...", "#####"]);
        const block = { x: 80, y: 56, width: 32, height: 16 };
        expect(move(map, [62, 27], [4, 0.5], { boxes: [block] })).toMatchObject(
            {
                x: 66,
                y: 26,
                ground: block,
            },
        );
    });

    test("can't climb onto a box when there's no room under the roof", () => {
        const map = asciiMap([".....", "./...", "#####"]);
        const block = { x: 80, y: 48, width: 32, height: 32 };
        const roof = { x: 64, y: -14, width: 32, height: 8 };
        expect(
            move(map, [62, 12], [4, 0.5], { boxes: [block, roof] }),
        ).toMatchObject({
            x: 62,
            y: 12,
            right: true,
            ground: "slope",
        });
    });

    test("drops through a one-way box at the end of a ramp", () => {
        const map = asciiMap([".....", "./...", "#####"]);
        const block = { x: 80, y: 48, width: 32, height: 32, oneWay: true };
        expect(
            move(map, [62, 12], [4, 1], { boxes: [block], dropThrough: true }),
        ).toMatchObject({
            x: 66,
            y: 13,
            ground: null,
        });
    });

    test.each([
        [80, 49],
        [81, 48],
    ])(
        "a small drop or gap at the crest doesn't trap the rider in a box at (%d, %d)",
        (x, y) => {
            const map = asciiMap([".....", "./...", "#####"]);
            const block = { x, y, width: 32, height: 32 };
            expect(
                move(map, [62, 12], [4, 0.5], { boxes: [block], snap: 5 }),
            ).toMatchObject({
                x: 66,
                y: y - 16 - SIZE.height / 2,
                ground: block,
            });
        },
    );

    describe("a lift at the end of a slope", () => {
        const map = asciiMap([".....", "./...", "#####"]); // the slope ends at x 64, at a height of 32
        const lift = (top: number, dy: number) => ({
            x: 80,
            y: top + 4,
            width: 32,
            height: 8,
            dy,
        });
        /** Move a rider with a corner over the lift. */
        const ride = (x: number, feet: number, ground: ObstacleBox, dx = 0) => {
            const box = { x, y: feet - 12, width: 20, height: 24 };
            const args = { map, layers: "ground", box, dx, dy: 0.5 };
            const result = moveBox({ ...args, snap: 5, boxes: [ground] });
            return { feet: result.y + 12, ground: result.ground };
        };

        test("picks up a rider that waits on the slope", () => {
            const rising = lift(36, -2);
            expect(ride(58, 38, rising)).toEqual({ feet: 36, ground: rising });
        });

        test("a lift with dimensions from getters takes the same rider along", () => {
            const args = lift(30, -2);
            const rising = Object.assign(
                new Rectangle({ ...args, color: "red" }),
                { dy: args.dy },
            );
            const result = ride(60, 36, rising);
            expect(result.feet).toBe(30);
            expect(result.ground).toBe(rising);
        });

        test.each([false, true])(
            "leaves a falling box below it in the air (one-way %s)",
            (oneWay) => {
                // The slope is at 50. The box spans 38 to 46 and the lift rises from 32..34 to 31..33.
                const box = { x: 46, y: 42, width: 48, height: 8 };
                const platform = {
                    x: 80,
                    y: 32,
                    width: 32,
                    height: 2,
                    dy: -1,
                    oneWay,
                };
                const args = { map, layers: "ground", box, dx: 0, dy: 0.5 };
                expect(moveBox({ ...args, boxes: [platform] })).toMatchObject({
                    y: 42.5,
                    ground: null,
                });
            },
        );

        test("carries a rider on its edge down to the slope", () => {
            let feet = 31;
            for (const top of [33, 35, 37, 39]) {
                const ground = lift(top, 2);
                expect(ride(56, feet, ground)).toEqual({ feet: top, ground });
                feet = top;
            }
            expect(ride(56, feet, lift(41, 2))).toEqual({
                feet: 40,
                ground: "slope",
            });
        });

        test("keeps a rider on its edge when it stops, until it walks off", () => {
            const still = lift(32, 0);
            const onLift = { feet: 32, ground: still };
            expect(ride(56, 32, still)).toEqual(onLift);
            expect(ride(60, 32, still)).toEqual(onLift);
            expect(ride(60, 32, still, 1)).toEqual(onLift);
            expect(ride(60, 32, still, -1)).toEqual({
                feet: 37,
                ground: "slope",
            });
            // the slope is too far down
            expect(ride(56, 32, still, -1)).toEqual(onLift);
        });

        test.each([false, true])(
            "takes along a rider on the slope that leads up to it (one-way: %s)",
            (oneWay) => {
                const rising = { ...lift(30, -2), oneWay };
                expect(ride(60, 36, rising)).toEqual({
                    feet: 30,
                    ground: rising,
                });
            },
        );

        test("leaves a rider that walks away from it on the slope", () => {
            const rising = lift(30, -2);
            expect(ride(60, 36, rising, -1)).toEqual({
                feet: 37,
                ground: "slope",
            });
            expect(ride(60, 36, rising, 1)).toEqual({
                feet: 30,
                ground: rising,
            });
        });

        test("leaves a rider on the slope when it was higher than the end of that", () => {
            const rising = { ...lift(26, -2), oneWay: true };
            expect(ride(60, 36, rising)).toEqual({ feet: 36, ground: "slope" });
        });
    });

    describe("the corner of a box at the end of a slope", () => {
        const block = { x: 80, y: 48, width: 32, height: 32 }; // its top is where the slope ends
        const rows = (tile: string) => [".....", `./${tile}..`, "#####"];
        /** Fall by 6 until a corner is over the block, where the slope is at a height of 40. */
        const fall = (
            feet: number,
            tile: string,
            boxes?: ObstacleBox[],
            dx = 0,
        ) =>
            moveBox({
                map: asciiMap(rows(tile)),
                layers: "ground",
                box: { x: 56 - dx, y: feet - 12, width: 20, height: 24 },
                dx,
                dy: 6,
                boxes,
            });

        test.each([
            ["fixed", block],
            ["at rest", { ...block, dy: 0 }],
        ])("doesn't catch what falls on the slope, when it's %s", (_, box) => {
            const onTile = fall(30, "#");
            expect(onTile).toMatchObject({ y: 24, ground: null });
            expect(fall(30, ".", [box])).toEqual(onTile);
        });

        test("only holds what's level with it when it can have carried it there", () => {
            const lift = { ...block, dy: 0 };
            const onTile = fall(32, "#");
            expect(onTile).toMatchObject({ y: 26, ground: null });
            expect(fall(32, ".", [block])).toEqual(onTile);
            expect(fall(32, ".", [lift])).toMatchObject({
                y: 20,
                ground: lift,
            });
            // it wasn't over the lift before
            expect(fall(32, ".", [lift], 5)).toEqual(onTile);
        });

        test.each([56, 40])(
            "a box under the slope still holds what's in the slope, at x %i",
            (x) => {
                const map = asciiMap([".....", "./...", "....."]);
                const under = { x: 48, y: 78, width: 32, height: 32 };
                const box = { x, y: 48, width: 20, height: 24 };
                const args = { map, layers: "ground", box, dx: 0, dy: 6 };
                expect(moveBox({ ...args, boxes: [under] })).toMatchObject({
                    y: 50,
                    ground: under,
                });
            },
        );

        test("holds what's level with it at the low end, as a tile does", () => {
            const stand = (tile: string, boxes?: ObstacleBox[]) =>
                moveBox({
                    map: asciiMap([".....", "./...", `${tile}.###`]),
                    layers: "ground",
                    box: { x: 36, y: 52, width: 20, height: 24 },
                    dx: 0,
                    dy: 1,
                    boxes,
                });
            const low = { x: 16, y: 80, width: 32, height: 32 };
            expect(stand("#")).toMatchObject({ y: 52, ground: "tile" });
            expect(stand(".", [low])).toMatchObject({ y: 52, ground: low });
        });
    });

    test.each([
        [3, ["slope", null, null, null]],
        [5, [null, null, null, null]],
    ])(
        "walks off a box at rest onto a slope without a snap as off a tile, by %i px",
        (speed, grounds) => {
            const block = { x: 80, y: 48, width: 32, height: 32, dy: 0 };
            const rows = (tile: string) => [".....", `./${tile}..`, "#####"];
            const walkOff = (map: TileMap, boxes?: ObstacleBox[]) => {
                let box = { x: 66, y: 20, width: 20, height: 24 };
                return grounds.map(() => {
                    const args = { map, layers: "ground", box, boxes };
                    const result = moveBox({ ...args, dx: -speed, dy: 1 });
                    box = { ...box, x: result.x, y: result.y };
                    return result;
                });
            };
            const offTile = walkOff(asciiMap(rows("#")));
            expect(offTile.map(({ ground }) => ground)).toEqual(grounds);
            expect(walkOff(asciiMap(rows(".")), [block])).toEqual(offTile);
        },
    );

    // The floor ahead can be above the head of a low box. That isn't a ceiling.
    test("a low, wide box climbs towards a tile that's above its head", () => {
        const map = asciiMap(["......", "../###", "./####", "######"]);
        const box = { x: 58, y: 68, width: 80, height: 4 };
        const args = { map, layers: "ground", box, dy: 0.5, snap: 5 };
        expect(moveBox({ ...args, dx: 4 })).toMatchObject({
            x: 62,
            y: 64,
            right: false,
            ground: "slope",
        });
    });

    test.each([
        ["low and wide", { x: 46, y: 44, width: 48, height: 12 }, 4, 40],
        ["low and wide", { x: 40, y: 53, width: 80, height: 6 }, 4, 49],
        ["small and fast", { x: 50, y: 42, width: 8, height: 8 }, 16, 28],
    ])("a box that's %s climbs towards a platform, %o", (_, box, dx, y) => {
        const map = asciiMap([".....", "./...", "#####"]);
        for (const height of [4, 32]) {
            const platform = { x: 80, y: 32 + height / 2, width: 32, height };
            const boxes = [{ ...platform, dy: 0 }];
            const args = { map, layers: "ground", box, dx, dy: 0.5, snap: 18 };
            expect(moveBox({ ...args, boxes })).toMatchObject({
                x: box.x + dx,
                y,
                right: false,
            });
        }
    });

    test("a low, wide box can jump on a slope that leads to a platform", () => {
        const map = asciiMap([".....", "./...", "#####"]);
        const box = { x: 46, y: 44, width: 48, height: 12 };
        const platform = { x: 80, y: 34, width: 32, height: 4 };
        const args = { map, layers: "ground", box, dx: 0, dy: -6 };
        expect(moveBox({ ...args, boxes: [platform] })).toMatchObject({
            y: 38,
            top: false,
        });
    });

    test("walks up two steep slopes in a row", () => {
        const map = asciiMap([
            "........",
            "........",
            ".../####",
            "../#####",
            "########",
        ]);
        const up = walk(map, [30, 106], 1);
        expect(up.every(({ right, ground }) => !right && !!ground)).toBe(true);
        expect(up.at(-1)?.y).toBeCloseTo(42);
        const down = walk(map, [222, 42], -1);
        expect(down.every(({ left, ground }) => !left && !!ground)).toBe(true);
        expect(down.at(-1)?.y).toBeCloseTo(106);
    });

    test("leaves a slope when it walks down without a snap", () => {
        const down = walk(steep, [222, 42], -1, 0);
        expect(down.some(({ ground }) => ground === null)).toBe(true);
    });

    test("doesn't snap to a floor that's further down", () => {
        const step = asciiMap(["....", "....", "##..", "####"]);
        expect(move(step, [60, 42], [16, 0.5], { snap: 4 })).toMatchObject({
            x: 76,
            y: 42.5,
            ground: null,
        });
    });

    test("snaps down to another box", () => {
        const box = { x: 48, y: 74, ...SIZE, oneWay: true }; // its top is at 52
        const result = move(floor, [48, 27], [0, 0.5], {
            snap: 4,
            boxes: [box],
        });
        expect(result.y).toBe(30);
        expect(result.ground).toBe(box);
    });

    test("a jump into a slope goes on along it", () => {
        const result = move(steep, [70, 68], [8, -1]);
        expect(result).toMatchObject({ x: 78, right: false, ground: null });
        expect(result.y).toBeCloseTo(59); // a pixel above the floor, which is at 82 there
    });

    test("stops on a slope before its head gets into the ceiling", () => {
        const low = asciiMap(["..######", "........", "../#####", "########"]);
        let last = move(low, [40, 74], [3.2, 0.5], { snap: 4 });
        for (let step = 0; step < 30; step++)
            last = move(low, [last.x, last.y], [3.2, 0.5], { snap: 4 });
        expect(last).toMatchObject({ right: true, ground: "slope" });
        expect(last.y - SIZE.height / 2).toBeGreaterThanOrEqual(32);
        expect(last.x).toBeLessThan(90);
    });

    test("runs up a slope in steps that are longer than itself", () => {
        const size = { width: 8, height: 8 };
        let x = 40;
        let y = 156;
        for (let step = 0; step < 20; step++) {
            const box = { x, y, ...size };
            const moved = moveBox({
                map: hill,
                layers: "ground",
                box,
                dx: 10,
                dy: 1,
                snap: 11,
            });
            expect(moved.right).toBe(false);
            ({ x, y } = moved);
        }
        expect([x, y]).toEqual([240, 12]);
    });

    test("a low and wide box can jump from anywhere on a slope", () => {
        const stopped: number[] = [];
        for (let x = 100; x < 200; x++) {
            const box = { x, y: 248 - x, width: 40, height: 16 };
            const jump = { map: hill, layers: "ground", box, dx: 0, dy: -8 };
            if (moveBox(jump).top) stopped.push(x);
        }
        expect(stopped).toEqual([]);
    });

    test("walks up a slope with somebody on its head", () => {
        const rider = { ...SIZE, x: 80, y: 14, dy: 0 }; // the feet are at 36
        expect(
            move(steep, [80, 58], [3, 0.5], { boxes: [rider] }),
        ).toMatchObject({ x: 83, y: 55, right: false, ground: "slope" });
        // and not any further into something that doesn't move out of the way
        expect(
            move(steep, [83, 55], [3, 0.5], { boxes: [rider] }),
        ).toMatchObject({ x: 83, y: 55, right: true, ground: "slope" });
    });

    test("a solid box over a slope stops a climb", () => {
        const roof = { x: 80, y: 26, width: 64, height: 20 }; // bottom at 36
        expect(
            move(steep, [80, 58], [3, 0.5], { boxes: [roof] }),
        ).toMatchObject({
            x: 80,
            y: 58,
            right: true,
            ground: "slope",
        });
    });

    test.each([
        ["never moves", undefined, 72],
        ["can move", 0, 75],
    ])(
        "gets away from under a solid box over a slope that %s, after jumping into it",
        (_, dy, end) => {
            const roof = { x: 80, y: 26, width: 64, height: 20, dy }; // bottom at 36
            let [x, y] = [78, 60]; // 2 pixels below it
            for (const [dx, speedY] of [
                [3, -8],
                [3, 0.5],
                [-3, 0.5],
                [-3, -8],
            ]) {
                ({ x, y } = move(steep, [x, y], [dx, speedY], {
                    boxes: [roof],
                }));
            }
            expect(x).toBe(end);
        },
    );

    test("the underside of a separate slope overhead stops a climb", () => {
        const map = asciiMap(["../..", ".....", "../##", "#####"]);
        expect(move(map, [84, 54], [3, 0.5])).toMatchObject({
            x: 84,
            y: 54,
            right: true,
            ground: "slope",
        });
    });

    test("walks off the top of a slope with nothing behind it", () => {
        const cliff = asciiMap([
            "........",
            "........",
            "../.....",
            "###.....",
        ]);
        const steps = walk(cliff, [30, 74], 1, 4, 30);
        expect(steps.every(({ right }) => !right)).toBe(true);
        expect(steps.at(-1)?.ground).toBeNull();
        expect(steps.at(-1)?.x).toBeCloseTo(126);
    });

    test.each<[string, string, -1 | 1]>([
        ["left", "####/#######", -1],
        ["right", "#######\\####", 1],
    ])(
        "a jump to the %s stops at the wall at the low side of a slope",
        (_name, row, direction) => {
            const map = asciiMap(["............", row, "############"]);
            for (let start = 172; start < 330; start++) {
                let x = direction < 0 ? start : map.width - start;
                let y = 32 - 22;
                let speedY = -8;
                let snap = 0;
                for (let step = 0; step < 90; step++) {
                    const last = move(
                        map,
                        [x, y],
                        [(direction * 200) / 60, speedY],
                        { snap },
                    );
                    ({ x, y } = last);
                    snap = last.ground ? 5 : 0;
                    speedY = (last.ground ? 0 : speedY) + 1400 / 3600;
                    expect(
                        map.getTileAt("ground", x, y + 21)?.collision,
                        `from ${start}, step ${step}`,
                    ).not.toBe("solid");
                }
            }
        },
    );

    // its bottom is at 64, 32 pixels above the floor
    test.each<[string, string, number, number, Partial<MoveBoxResult>]>([
        ["on the floor", "......./##...", 170, 74, { x: 214, right: true }],
        ["in the air", "......./##...", 170, 70, { x: 214, right: true }],
        ["to the left", "...##\\......", 246, 74, { x: 202, left: true }],
        [
            "under the high side",
            "...##/......",
            246,
            74,
            { x: 202, left: true },
        ],
    ])(
        "a slope above the floor stops a box that's lower (%s)",
        (_name, row, x, y, result) => {
            const map = asciiMap([
                "............",
                row.slice(0, 12),
                "............",
                "############",
            ]);
            const direction = result.right ? 1 : -1;
            expect(move(map, [x, y], [direction * 70, 0])).toMatchObject(
                result,
            );
        },
    );

    test.each([1, -1])(
        "a box at the low side of a slope stays out of the wall next to it (%d)",
        (direction) => {
            // the walls end at 128, seen from the side that it comes from
            const map = asciiMap([
                "...........",
                "...........",
                direction > 0 ? "####/######" : "######\\####",
                "###########",
            ]);
            const mirror = (x: number) => (direction > 0 ? x : map.width - x);
            let x = 100;
            let y = 64 - 22;
            let lowest = 0;
            const walk = (speed: number) => {
                const last = move(
                    map,
                    [mirror(x), y],
                    [direction * speed, 0.5],
                    { snap: 5 },
                );
                x = mirror(last.x);
                y = last.y;
                lowest = Math.max(lowest, y + 22);
                if (x - 10 < 128 - 0.01) {
                    expect(y + 22, `at ${x}`).toBeLessThanOrEqual(64);
                }
                return last;
            };
            for (let step = 0; step < 12; step++) walk(3.2);
            for (let step = 0; step < 60; step++) walk(0); // down to the slope
            expect(lowest).toBeGreaterThan(70);
            for (let step = 0; step < 20; step++) walk(3.2);
            expect(y + 22).toBeCloseTo(64); // and out of it
            for (let step = 0; step < 30; step++) walk(-3.2);
            expect(x).toBeCloseTo(138);
        },
    );

    test("lands on a step at the high side of a slope, and not beside it on the slope", () => {
        const map = asciiMap(["......", "......", "..a###", "######"]);
        expect(move(map, [90, 20], [0, 60])).toMatchObject({
            y: 64 - 22,
            ground: "tile",
        });
        expect(move(map, [85, 20], [0, 60]).ground).toBe("slope");
        const wide = { x: 80, y: 20, width: 70, height: 40 };
        expect(
            moveBox({
                map: asciiMap(["......", "......", "..ab##", "######"]),
                layers: "ground",
                box: wide,
                dx: 0,
                dy: 60,
            }).ground,
        ).toBe("slope"); // it leads up to the tile that its corner is in
    });

    test("stops at a step at the high side of a slope", () => {
        const map = asciiMap(["......", "......", "..a###", "######"]);
        let last = move(map, [40, 74], [3.2, 0.5], { snap: 4 });
        for (let step = 0; step < 40; step++)
            last = move(map, [last.x, last.y], [3.2, 0.5], { snap: 4 });
        expect(last).toMatchObject({ x: 86, right: true, ground: "slope" });
    });

    test.each([
        [40, 20],
        [40, 16],
        [48, 16],
        [70, 40],
        [12, 12],
    ])("a box of %d x %d walks up and down steep slopes", (width, height) => {
        const map = asciiMap([
            "..............",
            "..............",
            "..../####\\....",
            ".../######\\...",
            "##############",
        ]);
        const size = { width, height };
        for (const direction of [1, -1]) {
            let x = direction > 0 ? 50 : map.width - 50;
            let y = 4 * 32 - height / 2;
            let highest = y;
            for (let step = 0; step < 110; step++) {
                const last = moveBox({
                    map,
                    layers: "ground",
                    box: { x, y, ...size },
                    dx: direction * 3.2,
                    dy: 0.5,
                    snap: 5,
                });
                expect(last.ground, `step ${step}`).not.toBeNull();
                expect(last.x, `step ${step}`).toBeCloseTo(x + direction * 3.2);
                ({ x, y } = last);
                highest = Math.min(highest, y);
            }
            expect(highest + height / 2).toBeCloseTo(2 * 32);
            expect(y + height / 2).toBeCloseTo(4 * 32);
        }
    });

    test("never gets into the ground of a random landscape", () => {
        const random = seededRandom(5);
        for (let round = 0; round < 400; round++) {
            // columns of solid tiles, with a slope on top of some of them
            const columns = Array.from({ length: 16 }, () => ({
                height: 1 + Math.floor(random.next() * 3),
                slope: "..../\\ab"[Math.floor(random.next() * 8)],
            }));
            const rows = Array.from({ length: 8 }, (_, line) =>
                columns
                    .map(({ height, slope }) =>
                        line >= 8 - height
                            ? "#"
                            : line === 7 - height
                              ? slope
                              : ".",
                    )
                    .join(""),
            );
            const map = asciiMap(rows);
            const speed = [3.2, 9, 20][round % 3];
            const [width, height] = [
                [20, 44],
                [40, 16],
                [12, 12],
                [70, 40],
            ][round % 4];
            let box = { x: 40 + random.next() * 430, y: 40 };
            let speedY = 0;
            let direction = 1;
            let onGround = false;
            for (let step = 0; step < 200; step++) {
                if (random.next() < 0.05) direction = -direction;
                const jumps = onGround && random.next() < 0.1;
                speedY = jumps ? -9 : Math.min(12, speedY + 0.5);
                const { x, y, ground } = moveBox({
                    map,
                    layers: "ground",
                    box: { ...box, width, height },
                    dx: direction * speed,
                    dy: speedY,
                    snap: onGround && !jumps ? speed + 1 : 0,
                });
                const tile = map.getTileAt("ground", x, y + height / 2 - 0.01);
                if (tile?.collision === "solid")
                    throw new Error(
                        `${width} x ${height} in the ground at ${x}, ${y} from ${box.x}, ${box.y}:\n${rows.join("\n")}`,
                    );
                box = x < 0 || x > 512 ? { x: 256, y: 40 } : { x, y };
                onGround = ground !== null;
                if (onGround) speedY = 0;
            }
        }
    });
});

function pick(map: TileMap) {
    const { columns, lines, tileWidth, tileHeight, tileSets } = map;
    return { columns, lines, tileWidth, tileHeight, tileSets };
}
