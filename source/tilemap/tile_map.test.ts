import { describe, expect, test } from "vitest";
import { asciiMap } from "../../tests/tile_map";
import { TileMap, type TileMapArgs } from "./tile_map";
import { TileSet } from "./tile_set";

const FLIP_X = 0x80000000;
const FLIP_Y = 0x40000000;
const FLIP_DIAGONAL = 0x20000000;

test("a tileset finds a tile's picture past the margin and spacing", () => {
    const tileSet = new TileSet({
        name: "tiles",
        image: "tiles.png",
        tileWidth: 16,
        tileHeight: 16,
        count: 8,
        columns: 4,
        margin: 1,
        spacing: 2,
    });
    expect(tileSet.getSource(0)).toEqual({ x: 1, y: 1 });
    expect(tileSet.getSource(5)).toEqual({ x: 19, y: 19 });
});

describe("TileMap", () => {
    test("reads and changes tiles, with nothing outside of the map", () => {
        const map = asciiMap(["#.", ".#"]);
        expect(map.getTile("ground", 0, 0)?.collision).toBe("solid");
        expect(map.getTile("ground", 1, 0)).toBeNull();
        expect(map.getTile("ground", -1, 0)).toBeNull();
        expect(map.getTile("ground", 2, 0)).toBeNull();
        expect(map.getTile("ground", 0, 2)).toBeNull();
        expect(map.getTileAt("ground", 63.9, 32)?.number).toBe(1);

        map.setTile("ground", 0, 0, 0);
        expect(map.getTile("ground", 0, 0)).toBeNull();
        map.setTile("ground", 1, 0, 2);
        expect(map.getTile("ground", 1, 0)?.collision).toBe("oneWay");
    });

    test("fractional coordinates can't read or change another cell", () => {
        const map = asciiMap([".#", ".."]);
        // On a two-column map both positions would give the same index as (1, 0).
        for (const [column, line] of [
            [0, 0.5],
            [0.5, 0.25],
        ]) {
            expect(map.getTile("ground", column, line)).toBeNull();
            expect(() => map.setTile("ground", column, line, 0)).toThrow(
                RangeError,
            );
        }
        expect(map.getTile("ground", 1, 0)?.number).toBe(1);
    });

    test.each([1.9, 0x100000001, -0xffffffff])(
        "refuses tile number %d before it can be truncated to 1",
        (number) => {
            expect(() => twoTileSets([number, 0])).toThrow(RangeError);
            const map = twoTileSets([1, 2]);
            expect(() => map.setTile("ground", 1, 0, number)).toThrow(
                RangeError,
            );
            expect(map.getTile("ground", 1, 0)?.number).toBe(2);
        },
    );

    test("accepts signed and unsigned tile numbers with flip flags", () => {
        const signed = 1 | FLIP_X;
        const map = twoTileSets([signed, signed >>> 0]);
        for (const column of [0, 1]) {
            expect(map.getTile("ground", column, 0)).toMatchObject({
                id: 0,
                flipX: true,
            });
        }
    });

    test("converts between positions and tiles", () => {
        const map = asciiMap(["#.", ".#"]);
        expect(map.toGrid(63.9, 32)).toEqual({ column: 1, line: 1 });
        expect(map.toGrid(-0.1, 0)).toEqual({ column: -1, line: 0 });
        expect(map.toWorld(1, 0)).toEqual({ x: 48, y: 16 });
        expect([map.width, map.height]).toEqual([64, 64]);
    });

    test("a flipped slope goes the other way, or is solid upside down", () => {
        const map = asciiMap(["/..."]);
        map.setTile("ground", 1, 0, (3 | FLIP_X) >>> 0);
        map.setTile("ground", 2, 0, (3 | FLIP_Y) >>> 0);
        map.setTile("ground", 3, 0, (3 | FLIP_DIAGONAL) >>> 0);
        const [plain, mirrored, turned, diagonal] = [0, 1, 2, 3].map((column) =>
            map.getTile("ground", column, 0),
        );
        expect(plain?.collision).toEqual({ left: 0, right: 1 });
        expect(mirrored).toMatchObject({
            id: 2,
            flipX: true,
            flipY: false,
            collision: { left: 1, right: 0 },
        });
        expect(turned).toMatchObject({ flipY: true, collision: "solid" });
        expect(diagonal).toMatchObject({
            flipDiagonal: true,
            collision: "solid",
        });
    });

    test("finds the tileset of a number, and its tile's properties", () => {
        const map = twoTileSets([4, 5]);
        expect(map.getTile("ground", 0, 0)).toMatchObject({
            id: 3,
            tileSet: { name: "stones" },
            properties: {},
        });
        expect(map.getTile("ground", 1, 0)).toMatchObject({
            id: 0,
            tileSet: { name: "plants" },
            properties: { sound: "grass" },
        });
    });

    test("keeps its own copy of the data", () => {
        const data = [1, 1];
        const map = twoTileSets(data);
        data[0] = 0;
        expect(map.getTile("ground", 0, 0)).not.toBeNull();
        map.setTile("ground", 1, 0, 0);
        expect(data[1]).toBe(1);
    });

    const layer = { name: "ground", data: [1, 1] };
    test.each<[string, Partial<TileMapArgs>, RegExp]>([
        [
            "a number of no tileset",
            { layers: [{ name: "ground", data: [1, 99] }] },
            /"ground".*99/,
        ],
        [
            "data that's too short",
            { layers: [{ name: "ground", data: [1] }] },
            /"ground".*1.*2/,
        ],
        ["two layers with one name", { layers: [layer, layer] }, /"ground"/],
        [
            "tiles of another size than the map's",
            { tileWidth: 16 },
            /"plants".*32.*16/,
        ],
    ])("refuses %s", (_name, change, message) => {
        expect(() => twoTileSets([1, 1], change)).toThrow(message);
    });

    test("refuses an unknown layer, position or number", () => {
        const map = asciiMap(["#."]);
        expect(() => map.getTile("sky", 0, 0)).toThrow(/"sky"/);
        expect(() => map.setTile("ground", 2, 0, 1)).toThrow(RangeError);
        expect(() => map.setTile("ground", 0.5, 0, 1)).toThrow(RangeError);
        expect(() => map.setTile("ground", 0, 0, 7)).toThrow(RangeError);
        expect(map.getTile("ground", 0, 0)?.number).toBe(1);
    });
});

/** Two tiles in a line, from the tilesets "stones" (1 to 4) and "plants" (5 and 6). */
function twoTileSets(data: number[], change?: Partial<TileMapArgs>) {
    const size = { tileWidth: 32, tileHeight: 32 };
    return new TileMap({
        columns: 2,
        lines: 1,
        ...size,
        tileSets: [
            {
                first: 5,
                tileSet: new TileSet({
                    name: "plants",
                    image: "plants.png",
                    ...size,
                    count: 2,
                    columns: 2,
                    tiles: { 0: { properties: { sound: "grass" } } },
                }),
            },
            {
                first: 1,
                tileSet: new TileSet({
                    name: "stones",
                    image: "stones.png",
                    ...size,
                    count: 4,
                    columns: 2,
                }),
            },
        ],
        layers: [{ name: "ground", data }],
        ...change,
    });
}
