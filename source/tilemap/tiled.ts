import type { Vector } from "../vector.js";
import { TileMap, type TileMapLayer, type TileMapObject } from "./tile_map.js";
import {
    TileSet,
    type TileCollision,
    type TileInfo,
    type TileProperties,
    type TileProperty,
} from "./tile_set.js";

export interface TiledOptions {
    /**
     * The JSON of the tilesets that are in their own files, each by the path that the map has for it (its `source`, like
     * `"tiles.json"`).
     */
    tileSets?: Readonly<Record<string, unknown>>;
}

type Json = Readonly<Record<string, unknown>>;

/**
 * Make a `TileMap` from a map of the [Tiled](https://www.mapeditor.org/) editor, saved or exported as JSON. It doesn't
 * load anything: get the JSON of the map and of its tilesets with `Preload`.
 *
 *     const map = Game.parseTiledMap(Game.Preload.requireJson("level"), {
 *         tileSets: { "tiles.json": Game.Preload.requireJson("tiles") },
 *     });
 *
 * In the tileset, say what stops at a tile with a custom property named `collision`. Its value is `solid`, `oneWay` or
 * `slope`. A slope also has the numbers `left` and `right`, the height of its floor at each side from 0 to 1.
 *
 * It reads the tile layers, with their offset, opacity and visibility, the objects, and the custom properties that are
 * text, numbers or booleans. The parallax and tint of a layer, animations, and collision shapes from Tiled's editor are
 * left out. It throws an error that says what to change in Tiled for a map it can't read, like an isometric or an
 * infinite one.
 *
 * Examples -- `echo_woods`
 */
export function parseTiledMap(
    json: unknown,
    options: TiledOptions = {},
): TileMap {
    if (typeof json === "string") {
        throw new TypeError(
            "Expected the parsed JSON of a Tiled map. Export the map as JSON, and load it with JSON.parse() or Preload.",
        );
    }
    if (!isObject(json) || json.type !== "map") {
        throw new TypeError("This isn't the JSON of a Tiled map.");
    }
    if (json.orientation !== "orthogonal") {
        throw new Error(
            `The map is ${String(json.orientation)}. Only orthogonal maps are supported.`,
        );
    }
    if (json.infinite) {
        throw new Error(
            'The map is infinite. Turn off "Infinite" in its properties in Tiled.',
        );
    }

    const layers: TileMapLayer[] = [];
    const objects: TileMapObject[] = [];

    for (const layer of getList(json, "layers", "map")) {
        const name = getText(layer, "name");

        if (layer.type === "tilelayer") {
            layers.push(readLayer(layer, name));
        } else if (layer.type === "objectgroup") {
            const what = `layer "${name}"`;
            const offset = {
                x: getNumber(layer, "offsetx", what, 0),
                y: getNumber(layer, "offsety", what, 0),
            };

            for (const object of getList(layer, "objects", `layer "${name}"`)) {
                objects.push(readObject(object, name, offset));
            }
        } else {
            throw new Error(
                `The layer "${name}" is a ${layer.type === "imagelayer" ? "layer with an image" : String(layer.type)}. Only tile layers and object layers are supported.`,
            );
        }
    }

    return new TileMap({
        columns: getNumber(json, "width", "map"),
        lines: getNumber(json, "height", "map"),
        tileWidth: getNumber(json, "tilewidth", "map"),
        tileHeight: getNumber(json, "tileheight", "map"),
        tileSets: getList(json, "tilesets", "map").map((tileSet) => ({
            first: getNumber(tileSet, "firstgid", "tileset"),
            tileSet: readTileSet(findTileSet(tileSet, options)),
        })),
        layers,
        objects,
    });
}

function findTileSet(json: Json, { tileSets = {} }: TiledOptions) {
    const { source } = json;

    if (typeof source !== "string") return json;

    const found = Object.prototype.hasOwnProperty.call(tileSets, source)
        ? tileSets[source]
        : undefined;

    if (isObject(found)) return found;
    if (/\.tsx$/i.test(source)) {
        throw new Error(
            `The map uses the tileset "${source}", which is XML. Export the tileset as JSON and give it in \`tileSets\`, or embed it in the map.`,
        );
    }

    throw new Error(
        `The map uses the tileset "${source}". Give its JSON in \`tileSets\`, or embed it in the map.`,
    );
}

function readTileSet(json: Json) {
    const name = getText(json, "name");
    const what = `tileset "${name}"`;

    if (typeof json.image !== "string") {
        throw new Error(
            `The ${what} is a collection of images. Only tilesets based on one image are supported.`,
        );
    }

    const tiles: Record<number, TileInfo> = {};

    for (const tile of getList(json, "tiles", what, [])) {
        const id = getNumber(tile, "id", what);
        const properties = readProperties(tile);

        tiles[id] = {
            collision: readCollision(properties, `tile ${id} of the ${what}`),
            properties,
        };
    }

    return new TileSet({
        name,
        image: json.image,
        tileWidth: getNumber(json, "tilewidth", what),
        tileHeight: getNumber(json, "tileheight", what),
        count: getNumber(json, "tilecount", what),
        columns: getNumber(json, "columns", what),
        margin: getNumber(json, "margin", what, 0),
        spacing: getNumber(json, "spacing", what, 0),
        tiles,
    });
}

function readCollision(
    { collision, left, right }: TileProperties,
    what: string,
): TileCollision | undefined {
    if (
        collision === undefined ||
        collision === "solid" ||
        collision === "oneWay"
    ) {
        return collision;
    }
    if (collision !== "slope") {
        throw new Error(
            `The ${what} has the collision "${collision}". Use "solid", "oneWay" or "slope".`,
        );
    }

    if (!isHeight(left) || !isHeight(right)) {
        throw new Error(
            `The slope of the ${what} needs the properties "left" and "right", with numbers from 0 to 1.`,
        );
    }

    return { left, right };
}

function isHeight(value: TileProperty | undefined): value is number {
    return typeof value === "number" && value >= 0 && value <= 1;
}

function readLayer(json: Json, name: string): TileMapLayer {
    const { data } = json;

    if (!isNumbers(data)) {
        throw new Error(
            `The tiles of the layer "${name}" are encoded. Set "Tile Layer Format" to CSV in the properties of the map in Tiled.`,
        );
    }

    const what = `layer "${name}"`;

    return {
        name,
        data,
        x: getNumber(json, "offsetx", what, 0),
        y: getNumber(json, "offsety", what, 0),
        opacity: getNumber(json, "opacity", what, 1),
        visible: json.visible !== false,
        properties: readProperties(json),
    };
}

function readObject(
    json: Json,
    layer: string,
    offset: Vector, // of the layer
): TileMapObject {
    const what = `object ${String(json.id)} of the layer "${layer}"`;

    if (json.template !== undefined) {
        throw new Error(
            `The ${what} comes from a template. Turn on "Detach templates" in the export options of Tiled.`,
        );
    }

    const width = getNumber(json, "width", what, 0);
    const height = getNumber(json, "height", what, 0);
    const rotation = (getNumber(json, "rotation", what, 0) * Math.PI) / 180;
    // From its corner to its center: Tiled has the top left one, and the bottom left one for a tile.
    const x = width / 2;
    const y = json.gid === undefined ? height / 2 : -height / 2;
    const cos = rotation === 0 ? 1 : Math.cos(rotation);
    const sin = rotation === 0 ? 0 : Math.sin(rotation);

    return {
        name: getText(json, "name"),
        type: getText(json, "type") || getText(json, "class"),
        layer,
        x: getNumber(json, "x", what) + offset.x + x * cos - y * sin,
        y: getNumber(json, "y", what) + offset.y + x * sin + y * cos,
        width,
        height,
        rotation,
        properties: readProperties(json),
    };
}

function readProperties(json: Json): TileProperties {
    const properties: Record<string, TileProperty> = {};

    for (const { name, value } of getList(json, "properties", "", [])) {
        if (
            typeof name === "string" &&
            (typeof value === "string" ||
                typeof value === "number" ||
                typeof value === "boolean")
        ) {
            properties[name] = value;
        }
    }

    return properties;
}

function isObject(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumbers(value: unknown): value is number[] {
    return (
        Array.isArray(value) &&
        value.every((number) => typeof number === "number")
    );
}

function getText(json: Json, key: string) {
    const value = json[key];

    return typeof value === "string" ? value : "";
}

function getNumber(json: Json, key: string, what: string, missing?: number) {
    const value = json[key] ?? missing;

    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`The ${what} has no number for "${key}".`);
    }

    return value;
}

function getList(json: Json, key: string, what: string, missing?: Json[]) {
    const value = json[key] ?? missing;

    if (!Array.isArray(value) || !value.every(isObject)) {
        throw new Error(`The ${what} has no list of "${key}".`);
    }

    return value as Json[];
}
