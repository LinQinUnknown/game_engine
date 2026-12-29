import { afterEach, expect, test } from "vitest";
import { darkestSeam } from "../../tests/tile_seams";
import { resetGame } from "../testing";

afterEach(resetGame);

// Unlike Chromium, WebKit smooths the edges of images that aren't on whole pixels.
test("Safari shows no lines between tiles", async () => {
    expect(await darkestSeam("2d")).toBe(255);
});
