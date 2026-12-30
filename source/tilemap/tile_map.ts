import type { TileCollision, TileProperties, TileSet } from "./tile_set.js";

/** A tile of a `TileMap`. */
export interface Tile {
    /** Its number in the layer's data. */
    readonly number: number;
    readonly tileSet: TileSet;
    /** Its position in the tileset, from 0. */
    readonly id: number;
    /** Mirrored left to right. */
    readonly flipX: boolean;
    /** Mirrored top to bottom. */
    readonly flipY: boolean;
    /** Mirrored along the line from its top left to its bottom right, before the other two. Tiled rotates tiles with it. */
    readonly flipDiagonal: boolean;
    /** As it is in the map: a mirrored slope goes the other way, and a slope that's turned is solid. */
    readonly collision: TileCollision | undefined;
    readonly properties: TileProperties;
}

export interface TileMapLayer {
    /** Each layer needs its own name. */
    name: string;
    /** The number of each tile, line by line. 0 is empty (see `TileMapArgs.tileSets` for the others). */
    data: readonly number[];
    /** Where a `TileLayer` draws it. A layer that something collides with needs to be at 0, the default. */
    x?: number;
    /** See `x`. */
    y?: number;
    opacity?: number;
    visible?: boolean;
    properties?: TileProperties;
}

/** Something placed on a map, like where the player starts. */
export interface TileMapObject {
    name: string;
    type: string;
    /** The name of its layer. */
    layer: string;
    /** Its center, in pixels. */
    x: number;
    /** Its center, in pixels. */
    y: number;
    width: number;
    height: number;
    /** In radians, clockwise. */
    rotation: number;
    properties: TileProperties;
}

export interface TileMapArgs {
    columns: number;
    lines: number;
    tileWidth: number;
    tileHeight: number;
    /**
     * The tilesets, each with the number of its first tile. The other tiles have the numbers after it. A tile number
     * is a 32-bit integer, signed or unsigned. It can have Tiled's flags for a mirrored tile, `0x80000000` (left to
     * right), `0x40000000` (top to bottom) and `0x20000000` (diagonally).
     */
    tileSets: readonly { readonly first: number; readonly tileSet: TileSet }[];
    layers: readonly TileMapLayer[];
    objects?: readonly TileMapObject[];
}

const FLIP_X = 0x80000000;
const FLIP_Y = 0x40000000;
const FLIP_DIAGONAL = 0x20000000;
// Tiled can leave the hexagonal rotation flag set after switching to an orthogonal map.
const FLAGS = FLIP_X | FLIP_Y | FLIP_DIAGONAL | 0x10000000;

const NO_PROPERTIES: TileProperties = Object.freeze({});

/**
 * A map made of tiles: some layers with the number of a tile in each position, and objects. It's only data. Draw its
 * layers with `TileLayer`, and move something through it with `moveBox()`. Make one with `parseTiledMap()`, or in code:
 *
 *     const map = new Game.TileMap({
 *         columns: 3,
 *         lines: 2,
 *         tileWidth: 32,
 *         tileHeight: 32,
 *         tileSets: [{ first: 1, tileSet: tiles }],
 *         layers: [
 *             {
 *                 name: "ground",
 *                 data: [
 *                     0, 0, 0,
 *                     1, 1, 1,
 *                 ],
 *             },
 *         ],
 *     });
 *
 *     map.setTile("ground", 1, 1, 0); // a hole in the floor
 *
 * Examples -- `echo_woods`
 */
export class TileMap {
    readonly columns: number;
    readonly lines: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    /** In pixels. */
    readonly width: number;
    /** In pixels. */
    readonly height: number;
    readonly tileSets: TileMapArgs["tileSets"];
    readonly layers: readonly Readonly<TileMapLayer>[];
    readonly objects: readonly TileMapObject[];

    private readonly byName = new Map<
        string,
        { layer: Readonly<TileMapLayer>; data: number[] }
    >();
    private readonly tiles = new Map<number, Tile>();

    /**
     * Throws an error if the size isn't made of positive integers, the tiles of a tileset have another size than the
     * map's, or a layer has the wrong number of tiles, an unknown one, or the name of another layer.
     */
    constructor(args: TileMapArgs) {
        const { columns, lines, tileWidth, tileHeight } = args;

        for (const value of [columns, lines, tileWidth, tileHeight]) {
            if (!(Number.isInteger(value) && value > 0)) {
                throw new RangeError(
                    "The size of a map and of its tiles need to be positive integers.",
                );
            }
        }

        this.columns = columns;
        this.lines = lines;
        this.tileWidth = tileWidth;
        this.tileHeight = tileHeight;
        this.width = columns * tileWidth;
        this.height = lines * tileHeight;
        this.tileSets = [...args.tileSets];
        this.objects = [...(args.objects ?? [])];

        for (const { tileSet } of this.tileSets) {
            if (
                tileSet.tileWidth !== tileWidth ||
                tileSet.tileHeight !== tileHeight
            ) {
                throw new RangeError(
                    `The tiles of "${tileSet.name}" are ${tileSet.tileWidth}×${tileSet.tileHeight} pixels, and the map's are ${tileWidth}×${tileHeight}.`,
                );
            }
        }

        this.layers = args.layers.map((layer) => this.addLayer(layer));
    }

    private addLayer(args: TileMapLayer) {
        const { name } = args;
        const count = this.columns * this.lines;

        if (this.byName.has(name)) {
            throw new Error(`There's more than one layer named "${name}".`);
        }
        if (args.data.length !== count) {
            throw new RangeError(
                `The layer "${name}" has ${args.data.length} tiles instead of ${count}.`,
            );
        }

        const data = [...args.data];
        const layer = { ...args, data };

        for (const number of data) {
            if (number !== 0 && !this.findTile(number)) {
                throw new RangeError(
                    `The layer "${name}" has the tile ${number}, which isn't in a tileset.`,
                );
            }
        }

        this.byName.set(name, { layer, data });
        return layer;
    }

    /** Throws an error if there's no layer with that name. */
    getLayer(name: string) {
        return this.find(name).layer;
    }

    private find(name: string) {
        const found = this.byName.get(name);

        if (!found) {
            throw new Error(`The map has no layer named "${name}".`);
        }

        return found;
    }

    private isInside(column: number, line: number) {
        return (
            Number.isInteger(column) &&
            Number.isInteger(line) &&
            column >= 0 &&
            column < this.columns &&
            line >= 0 &&
            line < this.lines
        );
    }

    /** The tile at a column and line. `null` for empty cells, non-integer coordinates or positions outside the map. */
    getTile(layer: string, column: number, line: number): Tile | null {
        const { data } = this.find(layer);

        return this.isInside(column, line)
            ? this.findTile(data[line * this.columns + column])
            : null;
    }

    /** The tile of a layer at a position in pixels. `null` when it's empty, or outside of the map. */
    getTileAt(layer: string, x: number, y: number) {
        const { column, line } = this.toGrid(x, y);

        return this.getTile(layer, column, line);
    }

    /**
     * Change a tile. It's drawn, and collided with, from then on.
     *
     * Throws a `RangeError` for non-integer coordinates, positions outside the map or an unknown tile number.
     *
     * @param number The number of the tile (see `TileMapArgs.tileSets`), or 0 to leave it empty.
     */
    setTile(layer: string, column: number, line: number, number: number) {
        const { data } = this.find(layer);

        if (!this.isInside(column, line)) {
            throw new RangeError(
                `The column ${column} and line ${line} aren't in the map.`,
            );
        }
        if (number !== 0 && !this.findTile(number)) {
            throw new RangeError(`There's no tile with the number ${number}.`);
        }

        data[line * this.columns + column] = number;
    }

    /** The column and line of a position in pixels. It can be outside of the map. */
    toGrid(x: number, y: number) {
        return {
            column: Math.floor(x / this.tileWidth),
            line: Math.floor(y / this.tileHeight),
        };
    }

    /** The center of a tile, in pixels. */
    toWorld(column: number, line: number) {
        return {
            x: (column + 0.5) * this.tileWidth,
            y: (line + 0.5) * this.tileHeight,
        };
    }

    /** Each number is only looked up once, as this is called for every tile that's drawn. */
    private findTile(number: number): Tile | null {
        if (number === 0) return null;

        let tile = this.tiles.get(number);

        if (!tile) {
            const made = this.makeTile(number);
            if (!made) return null;

            tile = made;
            this.tiles.set(number, tile);
        }

        return tile;
    }

    private makeTile(number: number): Tile | null {
        // Check before masking off flags. A bitwise OR in game code can give a signed tile number.
        if (
            !Number.isInteger(number) ||
            number < -0x80000000 ||
            number > 0xffffffff
        ) {
            return null;
        }

        const index = (number & ~FLAGS) >>> 0;
        const found = this.tileSets.find(
            ({ first, tileSet }) =>
                index >= first && index < first + tileSet.count,
        );
        if (!found) return null;

        const { first, tileSet } = found;
        const id = index - first;
        const { collision, properties = NO_PROPERTIES } = tileSet.getInfo(id);
        const flipX = (number & FLIP_X) !== 0;
        const flipY = (number & FLIP_Y) !== 0;
        const flipDiagonal = (number & FLIP_DIAGONAL) !== 0;

        return Object.freeze({
            number,
            tileSet,
            id,
            flipX,
            flipY,
            flipDiagonal,
            collision:
                typeof collision === "object"
                    ? turnSlope(collision, flipX, flipY || flipDiagonal)
                    : collision,
            properties,
        });
    }
}

function turnSlope(
    { left, right }: { left: number; right: number },
    mirrored: boolean,
    turned: boolean,
): TileCollision {
    if (turned) return "solid";

    return mirrored ? { left: right, right: left } : { left, right };
}
