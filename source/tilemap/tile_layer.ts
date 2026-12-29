import { Element, type ElementArgs } from "../element.js";
import type { Renderer } from "../renderer/renderer.js";
import * as Transform from "../transform.js";
import type { Tile, TileMap } from "./tile_map.js";
import type { TileSet } from "./tile_set.js";
import type { TileSetImage } from "./tile_set_image.js";

export interface TileLayerArgs extends ElementArgs {
    map: TileMap;
    /** The name of the layer to draw. */
    layer: string;
    /** The image of each tileset of the map (see `prepareTileSet()`). */
    images: readonly TileSetImage[];
}

/** The tiles to draw, and where their edges are. The last edge is the end of the last tile. */
interface View {
    column: number;
    line: number;
    xs: number[];
    ys: number[];
}

/**
 * Draws a layer of a `TileMap`. Its x/y is the top left corner of the map, not the center. It starts with the offset,
 * the opacity and the visibility that the layer has in the map.
 *
 *     Game.addElement(new Game.TileLayer({ map, layer: "ground", images }));
 *
 * It only draws the tiles in view, so a big map takes no longer than a small one. This needs it to be added to a canvas
 * directly, and not to be scaled or rotated. Otherwise it draws all of them. A change of the map (see
 * `TileMap.setTile()`) shows in the next frame.
 *
 * The edges of the tiles are drawn on whole pixels, as some browsers show lines between them otherwise. So a tile can
 * be up to half a pixel away from an element in the same position.
 *
 * It has no shape: it doesn't get the mouse events, and nothing collides with it. Move things through the map with
 * `moveBox()`.
 *
 * Examples -- `echo_woods`
 */
export class TileLayer extends Element {
    readonly map: TileMap;
    /** The name of the layer. */
    readonly layer: string;
    private readonly images = new Map<TileSet, TileSetImage>();

    /** Throws an error if the map has no layer with that name, or one of its tilesets has no image. */
    constructor(args: TileLayerArgs) {
        const { map, images } = args;
        const layer = map.getLayer(args.layer);

        super({ ...args, x: args.x ?? layer.x, y: args.y ?? layer.y });

        this.map = map;
        this.layer = args.layer;
        this.opacity = layer.opacity ?? 1;
        this.visible = layer.visible ?? true;

        for (const image of images) {
            this.images.set(image.tileSet, image);
        }
        for (const { tileSet } of map.tileSets) {
            if (!this.images.has(tileSet)) {
                throw new Error(
                    `The tileset "${tileSet.name}" has no image. Give the result of prepareTileSet() in \`images\`.`,
                );
            }
        }
    }

    override updateVertices() {
        this.vertices = null;
    }

    drawElement(renderer: Renderer) {
        const { column, line, xs, ys } = this.getView();

        renderer.save();
        this._applyTransform(renderer);

        for (let b = 0; b + 1 < ys.length; b++) {
            for (let a = 0; a + 1 < xs.length; a++) {
                const tile = this.map.getTile(this.layer, column + a, line + b);

                if (tile) {
                    this.drawTile(
                        renderer,
                        tile,
                        xs[a],
                        ys[b],
                        xs[a + 1] - xs[a],
                        ys[b + 1] - ys[b],
                    );
                }
            }
        }

        renderer.restore();
    }

    private getView(): View {
        const { map, _parent_canvas: canvas } = this;
        const { columns, lines, tileWidth, tileHeight } = map;
        const { a, b, c, d, e, f } = this._drawnTransform(Transform.IDENTITY);

        if (!canvas || a !== 1 || b !== 0 || c !== 0 || d !== 1) {
            return {
                column: 0,
                line: 0,
                xs: getEdges(0, columns, (column) => column * tileWidth),
                ys: getEdges(0, lines, (line) => line * tileHeight),
            };
        }

        const { camera } = canvas;
        const zoom = camera?.zoomAt(this.parallax) ?? 1;
        const origin = camera?.worldToScreen(0, 0, this.parallax);
        const horizontal = getRange(
            columns,
            tileWidth,
            e,
            origin?.x ?? 0,
            zoom,
            canvas.width,
        );
        const vertical = getRange(
            lines,
            tileHeight,
            f,
            origin?.y ?? 0,
            zoom,
            canvas.height,
        );

        return {
            column: horizontal.first,
            line: vertical.first,
            xs: horizontal.edges,
            ys: vertical.edges,
        };
    }

    private drawTile(
        renderer: Renderer,
        tile: Tile,
        x: number,
        y: number,
        width: number,
        height: number,
    ) {
        const image = this.images.get(tile.tileSet);
        if (!image) return;

        const { tileWidth, tileHeight } = this.map;
        const source = image.getSource(tile.id);
        const draw = (x: number, y: number, width: number, height: number) =>
            renderer.drawImage(
                image.image,
                source.x,
                source.y,
                tileWidth,
                tileHeight,
                x,
                y,
                width,
                height,
            );

        if (!tile.flipX && !tile.flipY && !tile.flipDiagonal) {
            draw(x, y, width, height);
            return;
        }

        renderer.save();
        renderer.translate(x + width / 2, y + height / 2);
        renderer.scale(tile.flipX ? -1 : 1, tile.flipY ? -1 : 1);

        if (tile.flipDiagonal) {
            renderer.rotate(Math.PI / 2);
            renderer.scale(1, -1);
            draw(-height / 2, -width / 2, height, width);
        } else {
            draw(-width / 2, -height / 2, width, height);
        }

        renderer.restore();
    }

    clone(): TileLayer {
        const element = new TileLayer({
            map: this.map,
            layer: this.layer,
            images: [...this.images.values()],
        });
        this._copyPropertiesTo(element);
        element.setPosition(this.x, this.y);

        return element;
    }
}

function getEdges(
    first: number,
    end: number,
    getEdge: (index: number) => number,
) {
    const edges = [];

    for (let index = first; index <= end; index++) {
        edges.push(getEdge(index));
    }

    return edges;
}

/** The tiles in view in one direction, with their edges on whole pixels of the canvas. */
function getRange(
    count: number,
    size: number,
    position: number, // of the layer
    origin: number, // where the position 0 is on the canvas
    zoom: number,
    canvasSize: number,
) {
    const start = -origin / zoom - position;
    const end = (canvasSize - origin) / zoom - position;
    const first = Math.max(0, Math.floor(start / size));
    const last = Math.min(count, Math.ceil(end / size));

    return {
        first,
        edges: getEdges(
            first,
            last,
            (index) =>
                (Math.round((position + index * size) * zoom + origin) -
                    origin) /
                    zoom -
                position,
        ),
    };
}
