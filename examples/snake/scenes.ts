import { Game } from "../shared";
import { Food } from "./food";
import { type Direction, Snake } from "./snake";

// The screens of the game. Each one adds what it needs, and the engine removes it when the game goes to another one.

const SQUARE_SIZE = 10;
const SQUARES = 25; // columns and lines
const FONT_SIZE = 20;
const KEYS: Partial<Record<string, Direction>> = {
    KeyA: "left",
    KeyD: "right",
    KeyW: "up",
    KeyS: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
};

let best = 0; // the longest snake so far

/** Some lines of text, until the player starts a game. */
class TextScreen extends Game.Scene {
    constructor(private readonly lines: string[]) {
        super();
    }

    override enter() {
        const { width, height } = Game.getCanvas();
        const top = height / 2 - (this.lines.length - 1) * FONT_SIZE;

        this.lines.forEach((text, index) => {
            this.addElement(
                new Game.Text({
                    x: width / 2,
                    y: top + index * FONT_SIZE * 2,
                    text,
                    fontSize: FONT_SIZE,
                    textAlign: "center",
                    textBaseline: "middle",
                }),
            );
        });

        const play = () => Game.setScene(new Play());

        this.listen(Game.getCanvasContainer(), "click", play);
        this.listen(window, "keydown", (event) => {
            if (event.code === "Space" && !event.repeat) {
                event.preventDefault(); // it would scroll the page
                play();
            }
        });
    }
}

export class Start extends TextScreen {
    constructor() {
        super([
            "Snake",
            "WASD or the arrow keys steer",
            "P pauses",
            "Press Space or click to start",
        ]);
    }
}

export class GameOver extends TextScreen {
    constructor(length: number) {
        best = Math.max(best, length);

        super([
            "Game Over!",
            `Tails: ${length}`,
            `Best: ${best}`,
            "Space or click to play again",
        ]);
    }
}

export class Play extends Game.Scene {
    override enter() {
        const { width, height } = Game.getCanvas();
        const gridSize = SQUARE_SIZE * SQUARES;
        const grid = new Game.ElementGrid({
            squareSize: SQUARE_SIZE,
            columns: SQUARES,
            lines: SQUARES,
            refX: (width - gridSize + SQUARE_SIZE) / 2,
            refY: (height - gridSize + SQUARE_SIZE) / 2,
            background: { color: "gray", fill: false },
        });
        this.onExit(() => grid.clear()); // the grid adds its background itself

        const snake = new Snake(this, grid, {
            column: 13,
            line: 13,
            length: 4,
        });
        const size = new Game.Text({
            x: 0,
            y: height - FONT_SIZE,
            text: `Tails: ${snake.length}`,
            fontSize: FONT_SIZE,
        });
        const paused = new Game.Text({
            x: width / 2,
            y: height - FONT_SIZE,
            text: "Paused",
            fontSize: FONT_SIZE,
            textAlign: "center",
        });
        paused.visible = false;
        this.addElement([size, paused]);

        this.addToGameLoop(
            () => {
                if (snake.move()) {
                    size.text = `Tails: ${snake.length}`;
                } else {
                    Game.setScene(new GameOver(snake.length));
                }
            },
            { delay: 0.1 },
        );

        this.addToGameLoop(
            () => {
                const position = grid.getRandomEmptyPosition();

                if (position !== null) {
                    const food = new Food();

                    this.addElement(food);
                    grid.add(food, position.column, position.line);
                }
            },
            { delay: 1 },
        );

        this.listen(window, "keydown", (event) => {
            const direction = KEYS[event.code];

            if (event.key.toLowerCase() === "p" && !event.repeat) {
                this.paused = !this.paused;
                paused.visible = this.paused;
            } else if (direction && !this.paused) {
                snake.turn(direction);
            }

            if (event.code.startsWith("Arrow")) {
                event.preventDefault(); // it would scroll the page
            }
        });
    }
}
