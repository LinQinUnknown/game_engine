// @vitest-environment jsdom
/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { resetGame, stubCanvasContext } from "../../source/testing";
import { Game } from "../shared";
import { Food } from "./food";
import { GameOver, Play, Start } from "./scenes";
import { Snake } from "./snake";

beforeEach(async () => {
    stubCanvasContext();
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        startPaused: true,
    });
});

afterEach(() => {
    resetGame();
    vi.restoreAllMocks();
});

const elements = () => Game.getCanvas().getAllChildren();
const texts = () =>
    elements()
        .filter((element) => element instanceof Game.Text)
        .filter((element) => element.visible)
        .map((element) => element.text)
        .join("\n");
const squares = (color: string) =>
    elements()
        .filter((element) => element instanceof Game.Rectangle)
        .filter((element) => element.color === color)
        .map(({ x, y }) => `${x},${y}`);
const press = (code: string, options: KeyboardEventInit = {}) =>
    window.dispatchEvent(
        new KeyboardEvent("keydown", {
            code,
            key: code.replace("Key", "").toLowerCase(),
            ...options,
        }),
    );
const run = (seconds: number) => {
    for (let step = 0; step < Math.round(seconds * 20); step++) Game.step(0.05);
};

describe("the screens", () => {
    test("the game waits until the player starts it", () => {
        Game.setScene(new Start());
        run(5);
        expect(texts()).toContain("Press Space or click to start");
        expect(squares("green")).toEqual([]);

        press("Space");
        expect(Game.getScene()).toBeInstanceOf(Play);
        expect(texts()).toBe("Tails: 4");

        Game.setScene(new Start());
        Game.getCanvasContainer().click();
        expect(Game.getScene()).toBeInstanceOf(Play);
    });

    test("a wall ends the game, which waits for the player again", () => {
        Game.setScene(new Play());
        run(1.1); // to the last column
        expect(Game.getScene()).toBeInstanceOf(Play);
        run(0.1);
        expect(Game.getScene()).toBeInstanceOf(GameOver);
        expect(squares("green")).toEqual([]);
        expect(texts()).toContain("Game Over!");
        run(5);
        expect(Game.getScene()).toBeInstanceOf(GameOver);

        press("Space", { repeat: true }); // held since the last game
        expect(Game.getScene()).toBeInstanceOf(GameOver);
        press("Space");
        expect(Game.getScene()).toBeInstanceOf(Play);
    });

    test("the end shows the length and the longest one so far", () => {
        Game.setScene(new GameOver(9));
        expect(texts()).toContain("Tails: 9");
        Game.setScene(new GameOver(5));
        expect(texts()).toContain("Tails: 5");
        expect(texts()).toContain("Best: 9");
    });

    test("P stops the snake and the food, and goes on from there", () => {
        Game.setScene(new Play());
        run(0.5);
        const before = squares("green");
        press("KeyP");
        press("KeyW"); // the snake doesn't turn while it's paused
        run(5);
        expect(texts()).toContain("Paused");
        expect(squares("green")).toEqual(before);
        expect(squares("red")).toEqual([]);

        press("KeyP");
        expect(texts()).not.toContain("Paused");
        run(0.5);
        expect(squares("red")).toHaveLength(1);
        expect(squares("green")).toHaveLength(4);
        expect(new Set(squares("green").map((at) => at.split(",")[1]))).toEqual(
            new Set([before[0].split(",")[1]]),
        );
    });

    test("many games in a row don't leave anything behind", () => {
        Game.setScene(new Play());
        const count = elements().length;
        for (let game = 0; game < 20; game++) {
            run(1.5);
            expect(Game.getScene()).toBeInstanceOf(GameOver);
            press("Space");
        }
        expect(elements()).toHaveLength(count);
        expect(squares("green")).toHaveLength(4);
        run(0.1);
        expect(squares("green")).toHaveLength(4);
    });
});

describe("the snake", () => {
    let grid: Game.ElementGrid;
    let scene: Game.Scene;

    beforeEach(() => {
        grid = new Game.ElementGrid({ squareSize: 10, columns: 8, lines: 8 });
        scene = new Game.Scene();
        Game.setScene(scene);
    });

    /** The squares of the grid, `#` for the snake and `o` for food. */
    const draw = (line: number) =>
        Array.from({ length: 8 }, (_, column) => {
            const element = grid.get(column, line);
            return element === null ? "." : element instanceof Food ? "o" : "#";
        }).join("");

    test("goes ahead, and turns to the sides only", () => {
        const snake = new Snake(scene, grid, { column: 3, line: 3, length: 3 });
        expect(draw(3)).toBe(".###....");
        snake.turn("left");
        snake.move();
        expect(draw(3)).toBe("..###...");
        snake.turn("up");
        snake.move();
        expect([draw(2), draw(3)]).toEqual(["....#...", "...##..."]);
    });

    test("two quick turns both count", () => {
        const snake = new Snake(scene, grid, { column: 3, line: 3, length: 3 });
        snake.turn("up");
        snake.turn("left");
        snake.move();
        snake.move();
        expect([draw(2), draw(3)]).toEqual(["..##....", "...#...."]);
    });

    test("food makes it longer by one", () => {
        const snake = new Snake(scene, grid, { column: 2, line: 3, length: 3 });
        const food = new Food();
        scene.addElement(food);
        grid.add(food, 3, 3);
        expect(snake.move()).toBe(true);
        expect(draw(3)).toBe("####....");
        expect(snake.length).toBe(4);
        expect(food.isDestroyed()).toBe(true);
        snake.move();
        expect(draw(3)).toBe(".####...");
    });

    test("it can't leave the grid or cross itself, but can follow its end", () => {
        const wall = new Snake(scene, grid, { column: 7, line: 0, length: 2 });
        expect(wall.move()).toBe(false);

        const circle = new Snake(scene, grid, {
            column: 4,
            line: 3,
            length: 4,
        });
        for (const direction of ["down", "left", "up", "right"] as const) {
            circle.turn(direction);
            expect(circle.move()).toBe(true);
        }
        expect([draw(3), draw(4)]).toEqual(["...##...", "...##..."]);

        const crossed = new Snake(scene, grid, {
            column: 5,
            line: 6,
            length: 5,
        });
        crossed.turn("down");
        crossed.move();
        crossed.turn("left");
        crossed.move();
        crossed.turn("up");
        expect(crossed.move()).toBe(false);
    });
});
