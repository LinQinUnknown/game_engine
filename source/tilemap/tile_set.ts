/** A custom property of a tile, a layer or an object of a map. */
export type TileProperty = string | number | boolean;

export type TileProperties = Readonly<Record<string, TileProperty>>;

/**
 * A tile with a sloped floor. `left` and `right` are the height of the floor at each side of the tile, from 0 (its
 * bottom) to 1 (its top).
 */
export interface TileSlope {
    readonly left: number;
    readonly right: number;
}

/**
 * What stops at a tile: everything (`"solid"`), only what comes down on its top (`"oneWay"`), or what stands on its
 * slope.
 */
export type TileCollision = "solid" | "oneWay" | TileSlope;

export interface TileInfo {
    /** Nothing stops at the tile without it. */
    readonly collision?: TileCollision;
    readonly properties?: TileProperties;
}

export interface TileSetArgs {
    name: string;
    /** The name of its image. It's only drawn by a `TileLayer` (see `prepareTileSet()`). */
    image: string;
    tileWidth: number;
    tileHeight: number;
    /** How many tiles it has. */
    count: number;
    /** How many tiles there are in a line of the image. */
    columns: number;
    /** Pixels around all the tiles in the image (default 0). */
    margin?: number;
    /** Pixels between the tiles in the image (default 0). */
    spacing?: number;
    /** What's known about each tile, by its id. The ids start at 0, and go left to right, then down. */
    tiles?: Readonly<Record<number, TileInfo>>;
}

const NOTHING: TileInfo = Object.freeze({});

/**
 * What the tiles of a `TileMap` are: where they are in an image, and what stops at them. It's only data, so maps and
 * collisions work without the image.
 *
 *     const tiles = new Game.TileSet({
 *         name: "forest",
 *         image: "forest.png",
 *         tileWidth: 32,
 *         tileHeight: 32,
 *         count: 16,
 *         columns: 4,
 *         tiles: {
 *             0: { collision: "solid" },
 *             1: { collision: "oneWay" },
 *             2: { collision: { left: 0, right: 1 } }, // goes up to the right
 *         },
 *     });
 */
export class TileSet {
    readonly name: string;
    readonly image: string;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly count: number;
    readonly columns: number;
    readonly margin: number;
    readonly spacing: number;
    private readonly tiles: Readonly<Record<number, TileInfo>>;

    /** Throws a `RangeError` if the size, the count or the columns aren't positive integers. */
    constructor(args: TileSetArgs) {
        const { tileWidth, tileHeight, count, columns } = args;

        for (const value of [tileWidth, tileHeight, count, columns]) {
            if (!(Number.isInteger(value) && value > 0)) {
                throw new RangeError(
                    `The size, the count and the columns of the tileset "${args.name}" need to be positive integers.`,
                );
            }
        }

        this.name = args.name;
        this.image = args.image;
        this.tileWidth = tileWidth;
        this.tileHeight = tileHeight;
        this.count = count;
        this.columns = columns;
        this.margin = args.margin ?? 0;
        this.spacing = args.spacing ?? 0;
        this.tiles = { ...args.tiles };
    }

    /** What's known about a tile, from its id. */
    getInfo(id: number): TileInfo {
        return this.tiles[id] ?? NOTHING;
    }

    /** The top left corner of a tile in the image, from its id. */
    getSource(id: number) {
        const column = id % this.columns;
        const line = Math.floor(id / this.columns);

        return {
            x: this.margin + column * (this.tileWidth + this.spacing),
            y: this.margin + line * (this.tileHeight + this.spacing),
        };
    }
}
