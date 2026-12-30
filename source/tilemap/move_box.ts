import type { TileMap } from "./tile_map.js";
import type { TileSlope } from "./tile_set.js";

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
     * How far it has moved up (negative) or down in this step, or 0. Leave it out for something that never moves.
     *
     * Move a lift before the boxes that can stand on it. Then a box that was above it lands on it, even if it has risen
     * past its feet. It also takes along a box that waits on the slope leading up to it, with a corner over it. It
     * doesn't lift a box into a ceiling, or into a solid box without a `dy`.
     * To follow a lift down, move the rider down with it first or give the rider enough `snap` to reach it.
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
    /**
     * What else can stop it. One with a `dy` that stands on its head makes room when it goes up a slope or with a lift,
     * so move that one after it.
     */
    boxes?: readonly ObstacleBox[];
    /** Fall through the one-way tiles and boxes. */
    dropThrough?: boolean;
    /**
     * How far it follows the floor down, in pixels (default 0). Without it, a box that walks down a slope keeps falling
     * for a moment. Give it a bit more than a step's `dx` while it walks, and leave it out while it jumps.
     */
    snap?: number;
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
    /** What it stands on: a tile, a sloped one, or one of the `boxes`. `null` in the air, and while it jumps. */
    ground: "tile" | "slope" | ObstacleBox | null;
}

const TOUCH = 1 / 1024; // how close two edges are to count as touching, as positions aren't exact
const FULL: TileSlope = { left: 1, right: 1 }; // the top of a solid tile
const MAX_PARTS = 1_000_000; // how many half tiles a move can have. No map needs more, and it would freeze the page.

/**
 * Move a box through the tiles of a map, and get where it ends and what stopped it. It goes up with the lift that it
 * stands on, then moves to the side, and then up or down. It stops at tiles that are `"solid"`, lands on the
 * `"oneWay"` ones, and walks over slopes (see `TileCollision`). On a slope, the middle of its bottom is on the floor.
 * Outside of the map only the other boxes can stop it.
 *
 * Start it outside of the tiles: it isn't pushed out of one, and falls through the floor that its bottom is in.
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
 * Throws a `RangeError` if the box coordinates, sizes, movement or snap distance aren't finite, or if it would move
 * more than 500,000 tiles at once.
 * Throws an error if one of the layers has an offset (`TileMapLayer.x` and `y`).
 *
 * Examples -- `echo_woods`
 */
export function moveBox(args: MoveBoxArgs): MoveBoxResult {
    const { map, box, dx, dy } = args;
    if (
        !Number.isFinite(dx) ||
        !Number.isFinite(dy) ||
        !Number.isFinite(args.snap ?? 0) ||
        !isFiniteBox(box) ||
        args.boxes?.some(
            (other) => !isFiniteBox(other) || !Number.isFinite(other.dy ?? 0),
        )
    ) {
        throw new RangeError(
            "Box coordinates, sizes, movement and snap distance must be finite.",
        );
    }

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

    if (parts > MAX_PARTS) {
        throw new RangeError("The movement is too large to split into steps.");
    }

    const mover = new Mover(args);

    // Before it moves, so that it can walk on to something that has risen too.
    if (dy >= 0) mover.ride();

    for (let part = 1; part <= parts; part++) {
        mover.moveX(box.x + dx * (part / parts));
        mover.moveY(box.y + dy * (part / parts));
    }

    // A lift can rise faster than a jump, and overtake it from below.
    if (dy < 0) mover.ride();

    return mover.result;
}

function isFiniteBox(box: Box) {
    return (
        Number.isFinite(box.x) &&
        Number.isFinite(box.y) &&
        Number.isFinite(box.width) &&
        Number.isFinite(box.height)
    );
}

/** A box on its way. */
class Mover {
    readonly result: MoveBoxResult;
    private readonly map: TileMap;
    private readonly layers: readonly string[];
    private readonly boxes: readonly ObstacleBox[];
    private readonly lifts: readonly ObstacleBox[]; // the ones that take this box along
    private readonly dropThrough: boolean;
    private readonly halfWidth: number;
    private readonly halfHeight: number;
    private readonly start: Box;
    private readonly up: boolean;
    private readonly snap: number;
    private landed = false;
    private shift = 0; // how far the slopes have moved it up or down

    constructor(args: MoveBoxArgs) {
        const { map, layers, box, boxes = [], dropThrough = false } = args;

        this.map = map;
        this.layers = typeof layers === "string" ? [layers] : layers;
        this.boxes = boxes;
        this.dropThrough = dropThrough;
        this.halfWidth = box.width / 2;
        this.halfHeight = box.height / 2;
        this.start = box;
        this.up = args.dy < 0;
        this.snap = args.snap ?? 0;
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

        this.lifts = boxes.filter((box) => this.isLiftedBy(box, args.dx)); // from the start position
    }

    moveX(to: number) {
        const { result } = this;

        if (to === result.x || result.left || result.right) return;

        const direction = to > result.x ? 1 : -1;
        const from = result.x;
        const edge = from + direction * this.halfWidth;
        const distance = Math.abs(to - from);
        const rate = Math.max(
            this.findRate(from, distance, direction),
            this.findRate(to, distance, direction),
        );
        const stop = this.findSide(
            direction,
            edge,
            to + direction * this.halfWidth,
        );
        let stopped = stop !== null;

        if (stop === null) result.x = to;
        else if (stop !== edge) result.x = stop - direction * this.halfWidth;

        if (rate > 0 && !this.climb(rate * distance, from, direction)) {
            result.x = from;
            stopped = true;
        }
        if (stopped) {
            if (direction > 0) result.right = true;
            else result.left = true;
        }
    }

    /** How steep the slope below a position rises in a direction. 0 without one, and when it goes down. */
    private findRate(x: number, distance: number, direction: 1 | -1) {
        const { tileWidth, tileHeight } = this.map;
        const bottom = this.result.y + this.halfHeight - TOUCH;
        const column = Math.floor(x / tileWidth);
        const lastLine = this.lastLine(bottom);
        const reach = (distance * tileHeight) / tileWidth; // up the steepest slope
        let rate = 0;

        for (
            let line = this.firstLine(bottom - reach);
            line <= lastLine;
            line++
        ) {
            const slope = this.getSlope(column, line);

            if (slope && direction * (slope.right - slope.left) > 0) {
                rate = Math.max(
                    rate,
                    (Math.abs(slope.right - slope.left) * tileHeight) /
                        tileWidth,
                );
            }
        }

        return rate;
    }

    /**
     * Lift the box onto the floor at its middle, when that's at most `limit` above its bottom.
     *
     * @return `false` if there's no room above it.
     */
    private climb(limit: number, from: number, direction: 1 | -1) {
        const { result } = this;
        const { tileWidth, tileHeight } = this.map;
        const bottom = result.y + this.halfHeight;
        const highest = bottom - limit - TOUCH;
        const column = Math.floor(result.x / tileWidth);
        const lastLine = this.lastLine(bottom - TOUCH);
        let floor = bottom;

        for (let line = this.firstLine(highest); line <= lastLine; line++) {
            const slope = this.getSlope(column, line);
            const y = slope
                ? this.getSurface(slope, line)
                : this.isFloor(column, line)
                  ? line * tileHeight
                  : Infinity;

            if (y >= highest && y < bottom) {
                floor = y;
                break;
            }
        }

        // When the middle leaves a slope, finish the climb onto a box just as onto a tile.
        const previous = Math.floor(from / tileWidth);
        if (column !== previous) {
            for (const box of this.boxes) {
                const top = box.y - box.height / 2;
                if (
                    top >= highest &&
                    top < floor &&
                    !(box.oneWay && this.dropThrough) &&
                    direction * (box.x - from) > 0 &&
                    this.isAcross(box) &&
                    this.leadsToBox(previous, box)
                ) {
                    floor = top;
                }
            }
        }

        if (floor === bottom) return true;
        if (!this.canRise(floor, "slope")) return false;
        this.moveTo(floor);
        return true;
    }

    /** Is the box beyond the high end of this slope and no higher than it? A higher box is a step. */
    private leadsToBox(column: number, box: ObstacleBox) {
        const { tileWidth, tileHeight } = this.map;
        const top = box.y - box.height / 2;
        const line = Math.floor((top + TOUCH) / tileHeight);
        const slope = this.getSlope(column, line);
        if (!slope || slope.left === slope.right) return false;
        const right = slope.right > slope.left;
        const edge = (column + (right ? 1 : 0)) * tileWidth;
        const beyond = right
            ? box.x - box.width / 2 >= edge - TOUCH
            : box.x + box.width / 2 <= edge + TOUCH;
        const y = (line + 1 - Math.max(slope.left, slope.right)) * tileHeight;
        return beyond && y <= top + TOUCH;
    }

    /** Put the bottom of the box somewhere else than where it would move to. */
    private moveTo(bottom: number) {
        const y = bottom - this.halfHeight;

        this.shift += y - this.result.y;
        this.result.y = y;
    }

    /**
     * The nearest side that stops the box's own side on its way. It's where the box already is, if that's inside of
     * something.
     */
    private findSide(direction: 1 | -1, from: number, to: number) {
        const { tileWidth, tileHeight } = this.map;
        const top = this.result.y - this.halfHeight + TOUCH;
        const middle = Math.floor(this.result.x / tileWidth);
        const firstLine = this.firstLine(top);
        const first = Math.floor((from - direction * TOUCH) / tileWidth);
        const lastColumn = this.map.columns - 1;
        const start =
            direction > 0 ? Math.max(0, first) : Math.min(lastColumn, first);
        const last =
            direction > 0
                ? Math.min(lastColumn, Math.ceil(to / tileWidth) - 1)
                : Math.max(0, Math.floor(to / tileWidth));
        let nearest: number | null = null;

        for (
            let column = start;
            nearest === null && direction * (last - column) >= 0;
            column += direction
        ) {
            const bottom = this.getReach(direction, column) - TOUCH;
            const lastLine = this.lastLine(bottom);

            for (let line = firstLine; line <= lastLine; line++) {
                const slope =
                    column === middle ? null : this.getSlope(column, line);
                const height = slope
                    ? direction > 0
                        ? slope.left
                        : slope.right
                    : 0;

                if (
                    this.isSolid(column, line) ||
                    (slope && (line + 1 - height) * tileHeight < bottom)
                ) {
                    nearest =
                        column === first
                            ? from
                            : (direction > 0 ? column : column + 1) * tileWidth;
                    break;
                }
            }
        }

        for (const box of this.boxes) {
            const { x, y, width, height, oneWay } = box;
            let side = x - (direction * width) / 2;

            if (
                oneWay ||
                this.isUnder(box, this.start) ||
                this.isFloorAhead(box, direction) ||
                y + height / 2 <= top ||
                this.lifts.includes(box) ||
                direction * (x - from) + width / 2 <= TOUCH // it's behind
            ) {
                continue;
            }

            if (direction * (side - from) < -TOUCH) side = from;
            if (direction * (to - side) <= 0) continue;
            if (nearest === null || direction * (nearest - side) > 0) {
                nearest = side;
            }
        }

        return nearest;
    }

    /**
     * How high the floor leads until the near side of a column, from the middle of the box: its bottom, or the end of
     * the slopes on the way up. On a slope, the corner of the box is in the floor ahead, and that doesn't stop it. A
     * step at the end of the slope does.
     */
    private getReach(
        direction: 1 | -1,
        end: number,
        bottom = this.result.y + this.halfHeight,
    ) {
        const { tileWidth, tileHeight } = this.map;
        const middle = Math.floor(this.result.x / tileWidth);
        let y = bottom;

        for (
            let column = middle;
            direction * (end - column) > 0;
            column += direction
        ) {
            const line = Math.floor((y - TOUCH) / tileHeight);
            const slope = this.getSlope(column, line);
            if (!slope) {
                const next = column + direction;
                if (column === middle && next >= 0 && next < this.map.columns)
                    continue;
                break;
            }

            const [near, far] =
                direction > 0
                    ? [slope.left, slope.right]
                    : [slope.right, slope.left];
            const start =
                column === middle
                    ? this.getSurface(slope, line)
                    : (line + 1 - near) * tileHeight;

            if (start < y - TOUCH) break;
            y = Math.min(y, (line + 1 - far) * tileHeight);
        }

        return y;
    }

    /** If the floor leads up to the top of a box, so that it's neither a wall nor a ceiling. */
    private isFloorAhead(box: ObstacleBox, direction: 1 | -1, bottom?: number) {
        const near = this.getNearColumn(box, direction);
        const reach = this.getReach(direction, near, bottom);

        return box.y - box.height / 2 >= reach - TOUCH;
    }

    /** The column of the side of a box that this one gets to first in a direction. */
    private getNearColumn(box: ObstacleBox, direction: 1 | -1) {
        const side = box.x - (direction * box.width) / 2;

        return Math.floor((side + direction * TOUCH) / this.map.tileWidth);
    }

    moveY(to: number) {
        const { result } = this;

        to += this.shift;

        if (this.up) {
            this.rise(to);
            return;
        }

        const bottom = result.y + this.halfHeight;
        const end = this.landed ? bottom : to + this.halfHeight;
        const floor = this.findFloor(bottom, end, end + this.snap);

        if (floor) {
            result.y = floor.y - this.halfHeight;
            result.ground = floor.ground;
            this.landed = true;
            return;
        }

        result.y = end - this.halfHeight;
        const below = this.snap > 0 && this.findFloor(end, end + this.snap);

        if (below) this.moveTo(below.y);
        result.ground = below ? below.ground : null;
    }

    /** Whether the slope below its middle goes up to the top of something in another column, without a step. */
    private leadsUp(
        slope: TileSlope,
        line: number,
        column: number,
        top: number,
    ) {
        const direction = slope.right > slope.left ? 1 : -1;
        const middle = Math.floor(this.result.x / this.map.tileWidth);

        return (
            direction * (column - middle) > 0 &&
            this.getReach(direction, column, this.getSurface(slope, line)) <=
                top + TOUCH
        );
    }

    /** The first thing to stand on between two heights. A snap can go on from there, until `reach`. */
    private findFloor(from: number, to: number, reach = to) {
        const { tileWidth, tileHeight } = this.map;
        const [first, last] = this.columns();
        const middle = Math.floor(this.result.x / tileWidth);
        const lastLine = this.lastLine(to + TOUCH);
        let y = Infinity;
        let ground: MoveBoxResult["ground"] = "tile";

        for (
            let line = Math.max(0, Math.ceil((from - TOUCH) / tileHeight));
            y === Infinity && line <= lastLine;
            line++
        ) {
            const slope = this.getSlope(middle, line);
            const top = line * tileHeight;

            for (let column = first; column <= last; column++) {
                // Its middle is on a slope, and its corner in the tile that the slope leads up to.
                if (slope && this.leadsUp(slope, line, column, top)) continue;

                if (this.isFloor(column, line)) {
                    y = top;
                    break;
                }
            }
        }

        for (
            let line = this.firstLine(from - TOUCH);
            line <= lastLine;
            line++
        ) {
            const slope = this.getSlope(middle, line);
            if (!slope) continue;

            const surface = this.getSurface(slope, line);

            if (
                surface >= from - TOUCH &&
                surface <= to + TOUCH &&
                surface < y
            ) {
                y = surface;
                ground = "slope";
            }
        }

        for (const box of this.boxes) {
            const top = box.y - box.height / 2;

            if (
                top < y &&
                top <= to + TOUCH &&
                !(box.oneWay && this.dropThrough) &&
                this.isAcross(box) &&
                !this.stepsOff(box, reach) &&
                // A ledge already passed in another part of the move can't catch it from below.
                (from <= top + TOUCH ||
                    (this.lifts.includes(box) && this.canRise(top, box)))
            ) {
                y = top;
                ground = box;
            }
        }

        return y === Infinity ? null : { y, ground };
    }

    /**
     * If this box steps off another one onto the slope under its middle, even with a corner still over it. That's how
     * it leaves a tile too. A lift holds what stands on its edge while it moves, and once it stops, until that walks
     * off with the slope in reach.
     */
    private stepsOff(box: ObstacleBox, reach: number) {
        if (box.dy) return false;

        const { tileWidth, tileHeight } = this.map;
        const top = box.y - box.height / 2;
        const column = Math.floor(this.result.x / tileWidth);
        const line = Math.floor((top + TOUCH) / tileHeight);
        const slope = this.getSlope(column, line);
        if (!slope) return false;

        const direction = slope.right > slope.left ? 1 : -1;
        const near = this.getNearColumn(box, direction);
        if (!this.leadsUp(slope, line, near, top)) return false;
        if (box.dy === undefined) return true;

        const { x, y } = this.start;
        const wasOnEdge =
            Math.floor(x / tileWidth) === column &&
            Math.abs(y + this.halfHeight - top) <= TOUCH &&
            this.isAcross(box, x);
        const walksOff = direction * (this.result.x - x) < 0;
        const inReach = this.getSurface(slope, line) <= reach + TOUCH;

        return !wasOnEdge || (walksOff && inReach);
    }

    private rise(to: number) {
        const { result } = this;

        if (result.top) return;

        const y = this.findCeiling(to - this.halfHeight);
        result.top = y !== -Infinity;
        result.y = result.top ? y + this.halfHeight : to;
    }

    /** The nearest underside the head would cross, whether jumping, riding a lift or climbing a slope. */
    private findCeiling(end: number, support?: ObstacleBox | "slope") {
        const { tileHeight } = this.map;
        const [first, last] = this.columns();
        const from = this.result.y - this.halfHeight;
        const limit = support ? end + TOUCH : end;
        const lastLine = this.firstLine(limit);
        // Only a climb follows the slope at the destination. A lift can start under that slope.
        const floor = (support === "slope" ? end : from) + 2 * this.halfHeight;
        let y = -Infinity;

        for (
            let line =
                Math.min(
                    this.map.lines,
                    Math.floor((from + TOUCH) / tileHeight),
                ) - 1;
            y === -Infinity && line >= lastLine;
            line--
        ) {
            for (let column = first; column <= last; column++) {
                if (this.isCeiling(column, line, floor)) {
                    y = (line + 1) * tileHeight;
                    break;
                }
            }
        }

        for (const box of this.boxes) {
            const bottom = box.y + box.height / 2;

            if (
                box !== support &&
                !box.oneWay &&
                bottom > Math.max(y, limit) &&
                !this.lifts.includes(box) &&
                this.isUnder(box) &&
                !this.isFloorAhead(
                    box,
                    box.x > this.result.x ? 1 : -1,
                    floor,
                ) &&
                !(support && this.makesRoom(box, support))
            ) {
                y = Math.min(bottom, from);
            }
        }

        return y;
    }

    /**
     * If a box above this one makes room for it, as that one can move and does so after it. On a slope that's only what
     * stands on its head, so that anything else stops the climb. On a lift it's all of them, as one can be about to land
     * on it. One that its head is already in didn't make room the last time.
     */
    private makesRoom(box: ObstacleBox, support: ObstacleBox | "slope") {
        if (box.dy === undefined) return false;

        const head = this.start.y - this.halfHeight;
        const bottom = box.y + box.height / 2;

        return support === "slope"
            ? Math.abs(bottom - head) <= TOUCH &&
                  this.isAcross(box, this.start.x)
            : bottom <= head + TOUCH;
    }

    /**
     * If a box is above this one, and not beside it. When its head is already in the box, it's where it's less deep in
     * it. So the box stops either its head or its side, and it can get out. Without a `dy`, the box can only have come
     * from the side.
     */
    private isUnder(
        box: ObstacleBox,
        { x, y }: Pick<Box, "x" | "y"> = this.result,
    ) {
        const fromBelow = box.y + box.height / 2 - (y - this.halfHeight);
        const fromSide = this.halfWidth + box.width / 2 - Math.abs(box.x - x);

        return (
            fromSide > TOUCH &&
            (fromBelow <= TOUCH ||
                (box.dy !== undefined && box.y < y && fromBelow < fromSide))
        );
    }

    /** If a tile stops the head. The ones that its floor leads up to don't. */
    private isCeiling(column: number, line: number, floor: number) {
        const slope = this.isSolid(column, line)
            ? FULL
            : this.getSlope(column, line);
        if (!slope) return false;

        const { tileWidth, tileHeight } = this.map;
        const middle = Math.floor(this.result.x / tileWidth);
        // A small and fast box climbs onto a slope that's above its head.
        if (column === middle) {
            return this.getSurface(slope, line) < floor - TOUCH;
        }

        // A wide box's front corner can overlap the next tile when the floor leads up to its near edge.
        const direction = column > middle ? 1 : -1;
        const near = direction > 0 ? slope.left : slope.right;
        return (
            this.getReach(direction, column, floor) >
            (line + 1 - near) * tileHeight + TOUCH
        );
    }

    /**
     * If a box has risen through the feet of this one, so that it's a floor even before the vertical pass. It also
     * takes along what's on the slope that led up to it, where the feet were lower than its top, unless that walks away.
     */
    private isLiftedBy(box: ObstacleBox, dx: number) {
        const { dy = 0 } = box;
        if (dy >= 0 || !this.isAcross(box)) return false;

        const top = box.y - box.height / 2;
        const bottom = this.start.y + this.halfHeight;
        if (top >= bottom + TOUCH) return false;
        const previousTop = top - dy;
        if (bottom <= previousTop + TOUCH) return true;

        // Only a rider standing on the slope can be picked up with its feet below the previous top.
        const direction = box.x > this.start.x ? 1 : -1;
        if (direction * dx < 0) return false;
        const { tileWidth, tileHeight } = this.map;
        const column = Math.floor(this.start.x / tileWidth);
        const line = Math.floor((bottom - TOUCH) / tileHeight);
        const slope = this.getSlope(column, line);

        return (
            slope !== null &&
            direction * (slope.right - slope.left) > 0 &&
            Math.abs(this.getSurface(slope, line) - bottom) <= TOUCH &&
            this.leadsUp(
                slope,
                line,
                this.getNearColumn(box, direction),
                previousTop,
            )
        );
    }

    /** Go up with what has risen through its feet. */
    ride() {
        const { result } = this;

        for (const box of this.lifts) {
            const top = box.y - box.height / 2;
            if (
                top < result.y + this.halfHeight - TOUCH &&
                !(box.oneWay && this.dropThrough) &&
                this.isAcross(box) &&
                this.canRise(top, box)
            ) {
                this.moveTo(top);
                result.ground = box;
            }
        }
    }

    private canRise(bottom: number, support: ObstacleBox | "slope") {
        const end = bottom - 2 * this.halfHeight;
        return this.findCeiling(end, support) === -Infinity;
    }

    // Only visit tiles in the map, even when snapping or riding a lift a long way beyond it.
    private firstLine(y: number) {
        return Math.max(0, Math.floor(y / this.map.tileHeight));
    }

    private lastLine(y: number) {
        return Math.min(
            this.map.lines - 1,
            Math.floor(y / this.map.tileHeight),
        );
    }

    /** The first and last columns of the map that the box is over. */
    private columns() {
        const { x } = this.result;
        const { columns, tileWidth } = this.map;

        return [
            Math.max(0, Math.floor((x - this.halfWidth + TOUCH) / tileWidth)),
            Math.min(
                columns - 1,
                Math.floor((x + this.halfWidth - TOUCH) / tileWidth),
            ),
        ];
    }

    /** If a box is above or below this one. */
    private isAcross(box: Box, x = this.result.x) {
        return Math.abs(box.x - x) < this.halfWidth + box.width / 2 - TOUCH;
    }

    private isSolid(column: number, line: number) {
        return this.layers.some(
            (layer) =>
                this.map.getTile(layer, column, line)?.collision === "solid",
        );
    }

    /** If the top of a tile is a flat floor. */
    private isFloor(column: number, line: number) {
        return this.layers.some((layer) => {
            const collision = this.map.getTile(layer, column, line)?.collision;

            return (
                collision === "solid" ||
                (collision === "oneWay" && !this.dropThrough)
            );
        });
    }

    private getSlope(column: number, line: number): TileSlope | null {
        for (const layer of this.layers) {
            const collision = this.map.getTile(layer, column, line)?.collision;

            if (typeof collision === "object") return collision;
        }

        return null;
    }

    /** Where the floor of a slope is, at the middle of the box. */
    private getSurface({ left, right }: TileSlope, line: number) {
        const { tileWidth, tileHeight } = this.map;
        const across = this.result.x / tileWidth;
        const height = left + (right - left) * (across - Math.floor(across));

        return (line + 1 - height) * tileHeight;
    }
}
