// Draws the tileset of the Echo Woods example: `node scripts/draw-echo-tiles.mjs`
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const browser = await chromium.launch();

try {
    const page = await browser.newPage();
    const url = await page.evaluate(() => {
        const SIZE = 32;
        const EDGE = 4; // how thick the lighter top is
        const canvas = document.createElement("canvas");
        canvas.width = 8 * SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext("2d");

        /** A floor from a height to another one, from 0 (bottom) to 1 (top), and what's below it. */
        const drawFloor = (column, left, right) => {
            const x = column * SIZE;
            const from = (1 - left) * SIZE;
            const to = (1 - right) * SIZE;
            const fill = (color, offset) => {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(x, from + offset);
                ctx.lineTo(x + SIZE, to + offset);
                ctx.lineTo(x + SIZE, SIZE);
                ctx.lineTo(x, SIZE);
                ctx.fill();
            };
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, 0, SIZE, SIZE);
            ctx.clip();
            fill("#8fb3a5", 0);
            fill("#33454d", EDGE);
            ctx.restore();
        };

        drawFloor(0, 1, 1); // solid
        ctx.fillStyle = "#c9a66b"; // one-way
        ctx.fillRect(SIZE, 0, SIZE, 8);
        drawFloor(2, 0, 1); // slopes
        drawFloor(3, 0, 0.5);
        drawFloor(4, 0.5, 1);
        ctx.fillStyle = "#a8583f"; // door
        ctx.fillRect(5 * SIZE, 0, SIZE, SIZE);
        ctx.fillStyle = "#7d3f2c";
        for (const x of [6, 15, 24]) ctx.fillRect(5 * SIZE + x, 0, 2, SIZE);
        ctx.fillStyle = "#33454d"; // solid, below another tile
        ctx.fillRect(6 * SIZE, 0, SIZE, SIZE);

        return canvas.toDataURL("image/png");
    });

    await writeFile(
        new URL("../examples/assets/echo_woods/tiles.png", import.meta.url),
        Buffer.from(url.split(",")[1], "base64"),
    );
} finally {
    await browser.close();
}
