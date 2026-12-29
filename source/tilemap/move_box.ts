import type { TileMap } from "./tile_map.js";

/** A rectangle that isn't rotated. Its x/y is its center, in pixels. */
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** Something that isn't a tile, and stops a box: a crate, a lift, another character. */
export interface ObstacleBox extends Box {
    /** Only stop what comes down on its top. */
    readonly oneWay?: boolean;
    /**
     * How far it has moved up (negative) or down in this step. Move it before the boxes that can stand on it. Then a
     * box that was above it lands on it, even if it has risen past its feet.
     */
    readonly dy?: number;
}

export interface MoveBoxArgs {
    map: TileMap;
    /** The layers with the tiles that stop it. */
    layers: string | readonly string[];
    box: Box;
    /** How far to move it, in pixels. */
    dx: number;
    /** How far to move it, in pixels. */
    dy: number;
    /** What else can stop it. */
    boxes?: readonly ObstacleBox[];
    /** Fall through the one-way tiles and boxes. */
    dropThrough?: boolean;
}

export interface MoveBoxResult {
    /** The new center. */
    x: number;
    /** The new center. */
    y: number;
    /** Whether something stopped it on its left. */
    left: boolean;
    /** Whether something stopped it on its right. */
    right: boolean;
    /** Whether it hit something above it. */
    top: boolean;
    /** What it stands on: a tile, or one of the `boxes`. `null` in the air, and while it moves up. */
    ground: "tile" | ObstacleBox | null;
}

const TOUCH = 1 / 1024; // how close two edges are to count as touching, as positions aren't exact

/**
 * Move a box through the tiles of a map, and get where it ends and what stopped it. It moves to the side first, and
 * then up or down. It stops at tiles that are `"solid"`, and lands on the `"oneWay"` ones (see `TileCollision`).
 * Nothing stops it outside of the map.
 *
 * It changes nothing and works without a canvas. The same arguments give the same result in every browser, so it can
 * be used in the simulation of a `Timeline` or a `Rollback`.
 *
 *     const { x, y, ground } = Game.moveBox({
 *         map,
 *         layers: "ground",
 *         box: player,
 *         dx: speedX * deltaTime,
 *         dy: speedY * deltaTime,
 *     });
 *
 *     player.setPosition(x, y);
 *     if (ground) speedY = 0;
 *
 * Throws an error if one of the layers has an offset (`TileMapLayer.x` and `y`).
 *
 * Examples -- `echo_woods`
 */
export function moveBox(args: MoveBoxArgs): MoveBoxResult {
    const { map, box, dx, dy } = args;
    const mover = new Mover(args);
    // Parts of half a tile at most, so that it can't pass over something.
    const parts = Math.max(
        1,
        Math.ceil(
            2 *
                Math.max(
                    Math.abs(dx) / map.tileWidth,
                    Math.abs(dy) / map.tileHeight,
                ),
        ),
    );

    for (let part = 1; part <= parts; part++) {
        mover.moveX(box.x + dx * (part / parts));
        mover.moveY(box.y + dy * (part / parts));
    }

    return mover.result;
}

/** A box on its way. */
class Mover {
    readonly result: MoveBoxResult;
    private readonly map: TileMap;
    private readonly layers: readonly string[];
    private readonly boxes: readonly ObstacleBox[];
    private readonly dropThrough: boolean;
    private readonly halfWidth: number;
    private readonly halfHeight: number;
    private readonly startBottom: number;
    private readonly up: boolean;
    private landed = false;

    constructor(args: MoveBoxArgs) {
        const { map, layers, box, boxes = [], dropThrough = false } = args;

        this.map = map;
        this.layers = typeof layers === "string" ? [layers] : layers;
        this.boxes = boxes;
        this.dropThrough = dropThrough;
        this.halfWidth = box.width / 2;
        this.halfHeight = box.height / 2;
        this.startBottom = box.y + this.halfHeight;
        this.up = args.dy < 0;
        this.result = {
            x: box.x,
            y: box.y,
            left: false,
            right: false,
            top: false,
            ground: null,
        };

        for (const name of this.layers) {
            const { x = 0, y = 0 } = map.getLayer(name);

            if (x !== 0 || y !== 0) {
                throw new Error(
                    `The layer "${name}" has an offset, so nothing can collide with it.`,
                );
            }
        }
    }

    moveX(to: number) {
        const { result } = this;

        if (to === result.x || result.left || result.right) return;

        const direction = to > result.x ? 1 : -1;
        const edge = result.x + direction * this.halfWidth;
        const stop = this.findSide(
            direction,
            edge,
            to + direction * this.halfWidth,
        );

        if (stop === null) {
            result.x = to;
            return;
        }

        if (stop !== edge) result.x = stop - direction * this.halfWidth;
        if (direction > 0) result.right = true;
        else result.left = true;
    }

    /**
     * The nearest side that stops the box's own side on its way. It's where the box already is, if that's inside of
     * something.
     */
    private findSide(direction: 1 | -1, from: number, to: number) {
        const { tileWidth, tileHeight } = this.map;
        const top = this.result.y - this.halfHeight + TOUCH;
        const bottom = this.result.y + this.halfHeight - TOUCH;
        const firstLine = Math.floor(top / tileHeight);
        const lastLine = Math.floor(bottom / tileHeight);
        const first = Math.floor((from - direction * TOUCH) / tileWidth);
        const last =
            direction > 0
                ? Math.ceil(to / tileWidth) - 1
                : Math.floor(to / tileWidth);
        let nearest: number | null = null;

        for (
            let column = first;
            nearest === null && direction * (last - column) >= 0;
            column += direction
        ) {
            for (let line = firstLine; line <= lastLine; line++) {
                if (this.isSolid(column, line)) {
                    nearest =
                        column === first
                            ? from
                            : (direction > 0 ? column : column + 1) * tileWidth;
                    break;
                }
            }
        }

        for (const { x, y, width, height, oneWay } of this.boxes) {
            if (
                oneWay ||
                y - height / 2 >= bottom ||
                y + height / 2 <= top ||
                direction * (x - from) + width / 2 <= TOUCH // it's behind
            ) {
                continue;
            }

            let side = x - (direction * width) / 2;
            if (direction * (side - from) < -TOUCH) side = from;
            if (direction * (to - side) <= 0) continue;
            if (nearest === null || direction * (nearest - side) > 0) {
                nearest = side;
            }
        }

        return nearest;
    }

    moveY(to: number) {
        const { result } = this;

        if (this.up) {
            this.rise(to);
            return;
        }

        const bottom = result.y + this.halfHeight;
        const floor = this.findFloor(
            bottom,
            this.landed ? bottom : to + this.halfHeight,
        );

        if (floor) {
            result.y = floor.y - this.halfHeight;
            this.landed = true;
        } else if (!this.landed) {
            result.y = to;
        }
        result.ground = floor?.ground ?? null;
    }

    /** The first thing to stand on between two heights. */
    private findFloor(from: number, to: number) {
        const { tileHeight } = this.map;
        const [first, last] = this.columns();
        const lastLine = Math.floor((to + TOUCH) / tileHeight);
        let y = Infinity;
        let ground: "tile" | ObstacleBox = "tile";

        for (
            let line = Math.ceil((from - TOUCH) / tileHeight);
            y === Infinity && line <= lastLine;
            line++
        ) {
            for (let column = first; column <= last; column++) {
                if (
                    this.isSolid(column, line) ||
                    (!this.dropThrough && this.isOneWay(column, line))
                ) {
                    y = line * tileHeight;
                    break;
                }
            }
        }

        for (const box of this.boxes) {
            const top = box.y - box.height / 2;

            if (
                top < y &&
                top <= to + TOUCH &&
                this.startBottom <= top - (box.dy ?? 0) + TOUCH &&
                !(box.oneWay && this.dropThrough) &&
                this.isAcross(box)
            ) {
                y = top;
                ground = box;
            }
        }

        return y === Infinity ? null : { y, ground };
    }

    private rise(to: number) {
        const { result } = this;

        if (result.top) return;

        const { tileHeight } = this.map;
        const [first, last] = this.columns();
        const from = result.y - this.halfHeight;
        const end = to - this.halfHeight;
        const lastLine = Math.floor(end / tileHeight);
        let y = -Infinity;

        for (
            let line = Math.floor((from + TOUCH) / tileHeight) - 1;
            y === -Infinity && line >= lastLine;
            line--
        ) {
            for (let column = first; column <= last; column++) {
                if (this.isSolid(column, line)) {
                    y = (line + 1) * tileHeight;
                    break;
                }
            }
        }

        for (const box of this.boxes) {
            const bottom = box.y + box.height / 2;

            if (
                !box.oneWay &&
                bottom > Math.max(y, end) &&
                bottom <= from + TOUCH &&
                this.isAcross(box)
            ) {
                y = bottom;
            }
        }

        result.top = y !== -Infinity;
        result.y = result.top ? y + this.halfHeight : to;
    }

    /** The first and last columns that the box is over. */
    private columns() {
        const { x } = this.result;
        const { tileWidth } = this.map;

        return [
            Math.floor((x - this.halfWidth + TOUCH) / tileWidth),
            Math.floor((x + this.halfWidth - TOUCH) / tileWidth),
        ];
    }

    /** If a box is above or below this one. */
    private isAcross(box: Box) {
        return (
            Math.abs(box.x - this.result.x) <
            this.halfWidth + box.width / 2 - TOUCH
        );
    }

    private isSolid(column: number, line: number) {
        return this.layers.some(
            (layer) =>
                this.map.getTile(layer, column, line)?.collision === "solid",
        );
    }

    private isOneWay(column: number, line: number) {
        return this.layers.some(
            (layer) =>
                this.map.getTile(layer, column, line)?.collision === "oneWay",
        );
    }
}
