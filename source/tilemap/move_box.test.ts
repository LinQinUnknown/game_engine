import { describe, expect, test } from "vitest";
import { asciiMap } from "../../tests/tile_map";
import { moveBox, type MoveBoxArgs, type MoveBoxResult } from "./move_box";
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
});

function pick(map: TileMap) {
    const { columns, lines, tileWidth, tileHeight, tileSets } = map;
    return { columns, lines, tileWidth, tileHeight, tileSets };
}
