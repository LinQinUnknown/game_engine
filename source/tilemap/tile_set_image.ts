import type { RendererImage } from "../renderer/renderer.js";
import type { TileSet } from "./tile_set.js";

/** The picture of a tileset, ready to be drawn by a `TileLayer` (see `prepareTileSet()`). */
export interface TileSetImage {
    readonly tileSet: TileSet;
    readonly image: RendererImage;
    /** The top left corner of a tile in this image, from its id. */
    getSource(id: number): { x: number; y: number };
}

const PADDING = 2; // pixels around each tile

/**
 * Get the image of a tileset ready for a `TileLayer`. Do it once, after loading it.
 *
 *     const images = await Promise.all(
 *         map.tileSets.map(({ tileSet }) =>
 *             Game.prepareTileSet(tileSet, Game.Preload.requireImage(tileSet.image)),
 *         ),
 *     );
 *
 * It copies the tiles, and repeats the pixels at their edges around them. Otherwise a bit of the next tile in the image
 * shows at the edges when the camera is between two pixels, or zoomed.
 *
 * The promise rejects with an error if the image is too small for the tiles.
 */
export async function prepareTileSet(
    tileSet: TileSet,
    image: HTMLImageElement,
): Promise<TileSetImage> {
    // in a test without a browser
    if (typeof createImageBitmap === "undefined") {
        return { tileSet, image, getSource: (id) => tileSet.getSource(id) };
    }

    const { name, tileWidth, tileHeight, count, columns } = tileSet;
    const last = tileSet.getSource(count - 1);
    const right = tileSet.getSource(Math.min(count, columns) - 1).x + tileWidth;
    const { naturalWidth, naturalHeight } = image;

    if (naturalWidth < right || naturalHeight < last.y + tileHeight) {
        throw new RangeError(
            `The image of the tileset "${name}" is ${naturalWidth}×${naturalHeight} pixels. Its ${count} tiles need ${right}×${last.y + tileHeight}.`,
        );
    }

    const width = tileWidth + 2 * PADDING;
    const height = tileHeight + 2 * PADDING;
    const getSource = (id: number) => ({
        x: (id % columns) * width + PADDING,
        y: Math.floor(id / columns) * height + PADDING,
    });
    const canvas = document.createElement("canvas");

    canvas.width = columns * width;
    canvas.height = Math.ceil(count / columns) * height;

    const ctx = canvas.getContext("2d");

    if (!ctx) {
        throw new Error("The canvas has no 2d context.");
    }

    ctx.imageSmoothingEnabled = false;

    for (let id = 0; id < count; id++) {
        const from = tileSet.getSource(id);
        const to = getSource(id);

        for (const x of getBands(from.x, to.x, tileWidth)) {
            for (const y of getBands(from.y, to.y, tileHeight)) {
                ctx.drawImage(
                    image,
                    x.from,
                    y.from,
                    x.fromSize,
                    y.fromSize,
                    x.to,
                    y.to,
                    x.toSize,
                    y.toSize,
                );
            }
        }
    }

    // Unlike a canvas, WebGPU only uploads it once.
    return { tileSet, image: await createImageBitmap(canvas), getSource };
}

/** A tile in one direction: its first pixel repeated, itself, and its last pixel repeated. */
function getBands(from: number, to: number, size: number) {
    return [
        { from, fromSize: 1, to: to - PADDING, toSize: PADDING },
        { from, fromSize: size, to, toSize: size },
        {
            from: from + size - 1,
            fromSize: 1,
            to: to + size,
            toSize: PADDING,
        },
    ];
}
