import { describe, expect, test } from "vitest";
import map from "./fixtures/map.json"; // both saved by Tiled 1.12.2
import tiles from "./fixtures/tiles.json";
import { parseTiledMap } from "./tiled";

const options = { tileSets: { "tiles.json": tiles } };
const embedded = {
    ...map,
    tilesets: [{ firstgid: 1, ...tiles }],
};

describe("parseTiledMap()", () => {
    test("reads a map with an external tileset", () => {
        const result = parseTiledMap(map, options);
        expect(result).toMatchObject({
            columns: 4,
            lines: 2,
            tileWidth: 32,
            tileHeight: 32,
        });
        expect(result.layers.map(({ name }) => name)).toEqual([
            "ground",
            "sky",
        ]);
        expect(result.layers[0]).toMatchObject({
            x: 0,
            y: 0,
            opacity: 1,
            visible: true,
            data: [1, 2, 3, 0x80000003, 0, 4, 0, 0],
        });
        expect(result.layers[1]).toMatchObject({
            x: 8,
            y: -4,
            opacity: 0.5,
            visible: false,
            properties: { depth: 0.25 },
        });
        expect(result.tileSets[0].tileSet).toMatchObject({
            name: "tiles",
            image: "tiles.png",
            count: 8,
            columns: 4,
            margin: 2,
            spacing: 2,
        });
    });

    test("reads what stops at a tile, and its other properties", () => {
        const result = parseTiledMap(map, options);
        const collision = (column: number, line: number) =>
            result.getTile("ground", column, line)?.collision;
        expect(collision(0, 0)).toBe("solid");
        expect(collision(1, 0)).toBe("oneWay");
        expect(collision(2, 0)).toEqual({ left: 0, right: 0.5 });
        expect(collision(3, 0)).toEqual({ left: 0.5, right: 0 });
        expect(collision(1, 1)).toBeUndefined();
        expect(result.getTile("ground", 0, 0)?.properties).toEqual({
            collision: "solid",
            sound: "stone",
            weight: 3,
            wet: true,
        });
    });

    test("reads a map with the tileset in it", () => {
        const result = parseTiledMap(embedded);
        expect(result.getTile("ground", 2, 0)?.collision).toEqual({
            left: 0,
            right: 0.5,
        });
        expect(result.tileSets[0].tileSet.image).toBe("tiles.png");
    });

    test("gives the objects by their center", () => {
        const { objects } = parseTiledMap(map, options);
        const [exit, here, crate, ramp] = objects;
        expect(exit).toEqual({
            name: "exit",
            type: "door",
            layer: "things",
            x: 64,
            y: 80,
            width: 64,
            height: 32,
            rotation: 0,
            properties: { to: "cave" },
        });
        expect(here).toMatchObject({ type: "start", x: 10, y: 20, width: 0 });
        expect(crate).toMatchObject({ x: 48, y: 48 }); // Tiled has its bottom left corner
        expect(ramp.rotation).toBeCloseTo(Math.PI / 2);
        expect(ramp.x).toBeCloseTo(16); // turned around its top left corner
        expect(ramp.y).toBeCloseTo(96);
    });

    test("moves the objects by the offset of their layer", () => {
        const [, , things] = map.layers;
        const { objects } = parseTiledMap({
            ...embedded,
            layers: [{ ...things, offsetx: 100, offsety: 50 }],
        });
        expect(objects[0]).toMatchObject({ x: 164, y: 130 });
        expect(objects[1]).toMatchObject({ x: 110, y: 70 });
    });

    test("reads the type of an object from Tiled 1.9, which named it class", () => {
        const { objects } = parseTiledMap({
            ...embedded,
            layers: [
                {
                    type: "objectgroup",
                    name: "things",
                    objects: [{ id: 1, name: "a", class: "door", x: 1, y: 2 }],
                },
            ],
        });
        expect(objects[0]).toMatchObject({ type: "door", x: 1, y: 2 });
    });

    const [ground] = map.layers;
    const withTile = (properties: unknown[]) => ({
        ...map,
        tilesets: [{ firstgid: 1, ...tiles, tiles: [{ id: 0, properties }] }],
    });
    const withLayer = (change: object) => ({
        ...embedded,
        layers: [{ ...ground, ...change }],
    });

    test("ignores a leftover hexagonal rotation flag and keeps the orthogonal flips", () => {
        const result = parseTiledMap(
            withLayer({ data: [0x10000001, 0x90000003, 0, 0, 0, 0, 0, 0] }),
        );
        expect(result.getTile("ground", 0, 0)).toMatchObject({
            id: 0,
            collision: "solid",
            flipX: false,
            flipY: false,
            flipDiagonal: false,
        });
        expect(result.getTile("ground", 1, 0)).toMatchObject({
            id: 2,
            flipX: true,
            collision: { left: 0.5, right: 0 },
        });
    });

    test.each<[string, unknown, RegExp]>([
        ["an infinite map", { ...embedded, infinite: true }, /Infinite/],
        [
            "another orientation",
            { ...embedded, orientation: "isometric" },
            /isometric/,
        ],
        [
            "compressed or base64 data",
            withLayer({
                data: "AAAA",
                encoding: "base64",
                compression: "zlib",
            }),
            /"ground".*Tile Layer Format.*CSV/,
        ],
        [
            "a group",
            withLayer({ type: "group", name: "trees" }),
            /"trees".*group/,
        ],
        [
            "an image layer",
            withLayer({ type: "imagelayer", name: "hills" }),
            /"hills".*image/,
        ],
        ["a tileset that wasn't given", map, /"tiles\.json".*tileSets/],
        [
            "an XML tileset",
            { ...map, tilesets: [{ firstgid: 1, source: "tiles.tsx" }] },
            /"tiles\.tsx".*JSON/,
        ],
        [
            "a tileset made of separate images",
            {
                ...map,
                tilesets: [
                    { ...tiles, firstgid: 1, columns: 0, image: undefined },
                ],
            },
            /"tiles".*one image/,
        ],
        [
            "an unknown collision",
            withTile([{ name: "collision", value: "bouncy" }]),
            /"tiles".*bouncy/,
        ],
        [
            "a slope without its sides",
            withTile([
                { name: "collision", value: "slope" },
                { name: "left", value: 0 },
            ]),
            /slope.*left.*right/,
        ],
        [
            "a slope that's too high",
            withTile([
                { name: "collision", value: "slope" },
                { name: "left", value: 0 },
                { name: "right", value: 32 },
            ]),
            /slope.*from 0 to 1/,
        ],
        [
            "an object from a template",
            withLayer({
                type: "objectgroup",
                name: "things",
                objects: [{ id: 7, template: "door.tx", x: 0, y: 0 }],
            }),
            /"things".*template/,
        ],
        ["an XML map", '<?xml version="1.0"?><map></map>', /JSON/],
        ["something that isn't a map", null, /Tiled map/],
        ["a tileset instead of a map", tiles, /Tiled map/],
        [
            "a map with a part missing",
            { ...embedded, width: undefined },
            /width/,
        ],
    ])("explains what's wrong with %s", (_name, json, message) => {
        expect(() => parseTiledMap(json)).toThrow(message);
    });
});
