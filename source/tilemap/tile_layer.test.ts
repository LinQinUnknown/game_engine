// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from "vitest";
import * as Game from "../index";
import {
    RecordingRenderer,
    advanceFrame,
    resetGame,
    stubCanvasContext,
} from "../testing";
import { asciiMap } from "../../tests/tile_map";

beforeEach(async () => {
    stubCanvasContext();
    await Game.init({
        container: document.body,
        width: 320,
        height: 180,
        startPaused: true,
    });
});
afterEach(resetGame);

const full = (size: number) =>
    asciiMap(Array<string>(size).fill("#".repeat(size)));

async function makeLayer(map = full(200)) {
    const { tileSet } = map.tileSets[0];
    return new Game.TileLayer({
        map,
        layer: "ground",
        images: [await Game.prepareTileSet(tileSet, new Image())],
    });
}

/** Where the element draws tiles: `[x, y, width, height]` of each one. */
function drawn(element: Game.Element) {
    const renderer = new RecordingRenderer();
    element.draw(renderer);
    return renderer
        .callsTo("drawImage")
        .map((args) => args.slice(5) as [number, number, number, number]);
}

test.each<
    [string, Partial<Game.CameraArgs> & Partial<Game.Vector.Vector>, number]
>([
    ["at the start", {}, 60],
    ["half a tile to the right", { x: 176, y: 90 }, 66],
    ["with a zoom of 2", { x: 176, y: 90, zoom: 2 }, 20],
    ["past the corner of the map", { x: 0, y: 0 }, 15],
    ["away from the map", { x: -1000, y: 0 }, 0],
])(
    "draws only the tiles in view of a camera %s",
    async (_name, view, count) => {
        const canvas = Game.getCanvas();
        const { x = 160, y = 90, zoom } = view;
        canvas.camera = new Game.Camera({ width: 320, height: 180, zoom });
        canvas.camera.x = x;
        canvas.camera.y = y;
        const layer = await makeLayer();
        canvas.addChild(layer);
        expect(drawn(layer)).toHaveLength(count);
    },
);

test("draws only the tiles in view without a camera, wherever the layer is", async () => {
    const layer = await makeLayer();
    Game.addElement(layer);
    expect(drawn(layer)).toHaveLength(60);
    layer.setPosition(-48, -640);
    expect(drawn(layer)).toHaveLength(66);
    layer.setPosition(310, 170);
    expect(drawn(layer)).toEqual([[0, 0, 32, 32]]);
});

test("a layer that stays on the screen keeps the same tiles in view", async () => {
    const canvas = Game.getCanvas();
    canvas.camera = new Game.Camera({ width: 320, height: 180 });
    canvas.camera.x = canvas.camera.y = 1000;
    const layer = await makeLayer();
    layer.parallax = 0;
    canvas.addChild(layer);
    expect(drawn(layer)).toHaveLength(60);
});

test("puts the edges of the tiles on whole pixels, next to each other", async () => {
    const layer = await makeLayer(full(3));
    Game.addElement(layer);
    layer.setPosition(0.3, 10.6);
    const [first, second] = drawn(layer);
    expect(first[0]).toBeCloseTo(-0.3);
    expect(first[1]).toBeCloseTo(0.4);
    expect(second[0]).toBeCloseTo(first[0] + first[2]);
});

test("draws a layer between two steps where it's then", async () => {
    Game.setFixedTimestep(0.1);
    const layer = await makeLayer();
    Game.addElement(layer);
    Game.addToGameLoop(() => {
        layer.x -= 64;
    });
    // only a frame that's being drawn is between two steps
    const draw = layer.draw.bind(layer);
    let xs: unknown[] = [];
    layer.draw = () => {
        const renderer = new RecordingRenderer();
        draw(renderer);
        xs = renderer.callsTo("drawImage").map((args) => args[5]);
    };
    advanceFrame(0.1);
    advanceFrame(0.05);
    // halfway from 0 to -64: the columns from 1 to 10
    expect(Math.min(...(xs as number[]))).toBe(32);
    expect(xs).toHaveLength(60);
});

test("draws a tile that was changed", async () => {
    const map = full(4);
    const layer = await makeLayer(map);
    Game.addElement(layer);
    expect(drawn(layer)).toHaveLength(16);
    map.setTile("ground", 1, 1, 0);
    expect(drawn(layer)).toHaveLength(15);
});

test("draws all the tiles inside of a container, and of a turned layer", async () => {
    const inside = await makeLayer(full(20));
    Game.addElement(new Game.Container({ children: inside }));
    expect(drawn(inside)).toHaveLength(400);
    const turned = await makeLayer(full(20));
    turned.rotation = 1;
    Game.addElement(turned);
    expect(drawn(turned)).toHaveLength(400);
});

test("starts with the offset, opacity and visibility of its layer", async () => {
    const { layers, ...map } = full(4);
    const layer = await makeLayer(
        new Game.TileMap({
            ...map,
            layers: [
                { ...layers[0], x: 8, y: -4, opacity: 0.5, visible: false },
            ],
        }),
    );
    expect(layer).toMatchObject({ x: 8, y: -4, opacity: 0.5, visible: false });
});

test("a copy draws the same", async () => {
    const layer = await makeLayer(full(4));
    layer.setPosition(32, 0);
    const copy = layer.clone();
    Game.addElement([layer, copy]);
    expect(copy.x).toBe(32);
    expect(drawn(copy)).toEqual(drawn(layer));
});

test("names the tileset that has no image", () => {
    expect(
        () => new Game.TileLayer({ map: full(4), layer: "ground", images: [] }),
    ).toThrow(/"tiles"/);
});

test("names a layer that doesn't exist", async () => {
    const map = full(4);
    const image = await Game.prepareTileSet(
        map.tileSets[0].tileSet,
        new Image(),
    );
    expect(
        () => new Game.TileLayer({ map, layer: "sky", images: [image] }),
    ).toThrow(/"sky"/);
});
