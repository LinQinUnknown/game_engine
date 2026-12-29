import { TileMap, type TileMapObject } from "../source/tilemap/tile_map";
import { TileSet, type TileInfo } from "../source/tilemap/tile_set";

const TILES: Record<string, TileInfo> = {
    "#": { collision: "solid" },
    "-": { collision: "oneWay" },
    "/": { collision: { left: 0, right: 1 } },
    "\\": { collision: { left: 1, right: 0 } },
    a: { collision: { left: 0, right: 0.5 } },
    b: { collision: { left: 0.5, right: 1 } },
};
const CHARACTERS = "." + Object.keys(TILES).join(""); // the position of each one is its tile's number

/**
 * A map with tiles of 32 x 32 pixels and a layer "ground", from a drawing: `.` is empty, `#` solid, `-` one-way, `/`
 * and `\` are slopes, and `ab` is a gentle one, two tiles long.
 */
export function asciiMap(rows: string[], objects?: TileMapObject[]) {
    return new TileMap({
        columns: rows[0].length,
        lines: rows.length,
        tileWidth: 32,
        tileHeight: 32,
        tileSets: [
            {
                first: 1,
                tileSet: new TileSet({
                    name: "tiles",
                    image: "tiles.png",
                    tileWidth: 32,
                    tileHeight: 32,
                    count: CHARACTERS.length - 1,
                    columns: CHARACTERS.length - 1,
                    tiles: Object.values(TILES),
                }),
            },
        ],
        layers: [
            {
                name: "ground",
                data: Array.from(rows.join(""), (tile) =>
                    CHARACTERS.indexOf(tile),
                ),
            },
        ],
        objects,
    });
}
