import * as Utilities from "@drk4/utilities";
import { Game, eventPosition, exampleRenderer, runOnLoad } from "../shared";
import { Square } from "./square";

const DIFFICULTY = {
    beginner: {
        columns: 9,
        lines: 9,
        mines: 10,
    },
    intermediate: {
        columns: 16,
        lines: 16,
        mines: 40,
    },
    advanced: {
        columns: 30,
        lines: 16,
        mines: 99,
    },
};

type Difficulty = keyof typeof DIFFICULTY;

function isDifficulty(value: string): value is Difficulty {
    return Object.prototype.hasOwnProperty.call(DIFFICULTY, value);
}

const MAX_SCORES_SAVED = 5;

let CURRENT_DIFFICULTY: Difficulty = "beginner";
let TIMER: Utilities.Timer;

runOnLoad(async function () {
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        label: "Minesweeper board",
        renderer: exampleRenderer,
    });

    // disable the context menu (when right-clicking)
    Game.getCanvas().getHtmlCanvasElement().oncontextmenu = function (_event) {
        return false;
    };

    const manifest = [
        { id: "one", path: "one.png" },
        { id: "two", path: "two.png" },
        { id: "three", path: "three.png" },
        { id: "four", path: "four.png" },
        { id: "five", path: "five.png" },
        { id: "six", path: "six.png" },
        { id: "seven", path: "seven.png" },
        { id: "eight", path: "eight.png" },
        { id: "hidden", path: "hidden.png" },
        { id: "hidden_mouse_over", path: "hidden_mouse_over.png" },
        { id: "blank", path: "blank.png" },
        { id: "mine", path: "mine.png" },
        { id: "mine_flag", path: "mine_flag.png" },
        { id: "question_mark", path: "question_mark.png" },
    ];

    const preload = new Game.Preload({ saveGlobal: true });

    const canvasContainer = Game.getCanvasContainer();
    const loadingMessage = new Game.Message({
        body: "Loading..",
        container: canvasContainer,
    });

    preload.addEventListener("progress", function (progress) {
        loadingMessage.setBody("Loading.. " + progress + "%");
    });
    preload.addEventListener("complete", function () {
        loadingMessage.clear();

        // start the game
        addMenu();
        restart();
    });
    preload.loadManifest(manifest, "../assets/images/");
});

function addMenu() {
    // add the game menu
    const menu = new Game.Html.HtmlContainer();
    document.body.appendChild(menu.container);

    // restart button
    const restartButton = new Game.Html.Button({
        value: "Restart",
        callback: restart,
    });
    menu.addChild(restartButton);

    // show highscores
    const highscore = new Game.Html.Button({
        value: "Highscore",
        callback: showHighScores,
    });
    menu.addChild(highscore);

    // difficulty selection
    const difficulty = new Game.Html.MultipleOptions({
        options: ["beginner", "intermediate", "advanced"],
        callback: function (button, position, htmlElement) {
            selectDifficulty(htmlElement.textContent ?? "");
        },
    });
    menu.addChild(difficulty);

    // timer
    const timer = new Game.Html.Value({
        value: 0,
    });
    menu.addChild(timer);

    TIMER = new Utilities.Timer({
        updateElement: {
            element: timer.element,
        },
    });

    // init highscore
    Game.HighScore.init(MAX_SCORES_SAVED, "minesweeper_high_score", true);

    // setup keyboard shortcuts (`Game.Keyboard` leaves Space to a menu button that the player went to with Tab, but
    // not to one that was clicked, which keeps the focus)
    const controls = new Game.Keyboard({ restart: "Space" });

    Game.addToGameLoop(function () {
        if (controls.wasPressed("restart")) {
            restart();
        }
    });
}

/** Start a new game, with the selected difficulty. */
function restart() {
    Game.setScene(new Play(CURRENT_DIFFICULTY));
}

function selectDifficulty(difficulty: string) {
    if (!isDifficulty(difficulty)) {
        throw new Error("Wrong difficulty value.");
    }

    CURRENT_DIFFICULTY = difficulty;
    restart();
}

/** One game, with a new field of mines. */
class Play extends Game.Scene {
    private readonly settings: (typeof DIFFICULTY)[Difficulty];
    private readonly grid: Game.ElementGrid;
    private selected: Square | null = null; // the one under the mouse
    private hasEnded = false;

    constructor(private readonly difficulty: Difficulty) {
        super();

        this.settings = DIFFICULTY[difficulty];
        this.grid = new Game.ElementGrid({
            squareSize: Square.SIZE,
            columns: this.settings.columns,
            lines: this.settings.lines,
        });
    }

    override enter() {
        const { columns, lines, mines } = this.settings;

        Game.getCanvas().updateDimensions(
            columns * Square.SIZE,
            lines * Square.SIZE,
        );

        this.onExit(() => TIMER.reset());
        TIMER.start();

        const emptyPositions = this.grid.getEmptyPositions();
        const minesPositions = Utilities.getSeveralRandomInts(
            0,
            emptyPositions.length - 1,
            mines,
        );
        let square;
        let column, line;

        // add all the squares
        for (column = 0; column < columns; column++) {
            for (line = 0; line < lines; line++) {
                square = new Square();

                this.addElement(square);

                this.grid.add(square, column, line);
            }
        }

        // add the mines
        for (let a = minesPositions.length - 1; a >= 0; a--) {
            const index = minesPositions[a];
            const position = emptyPositions[index];

            square = this.grid.get(position.column, position.line);
            square.value = Square.VALUE.mine;
        }

        // add the remaining values
        for (column = 0; column < columns; column++) {
            for (line = 0; line < lines; line++) {
                square = this.grid.get(column, line);

                if (square.value !== Square.VALUE.mine) {
                    const minesAround = this.minesAround(column, line);

                    square.value = minesAround;
                }
            }
        }

        this.listen(document.body, "mousemove", (event) =>
            this.mouseMove(event),
        );
        this.listen(document.body, "mouseup", (event) =>
            this.mouseClick(event),
        );
    }

    private minesAround(column: number, line: number) {
        const neighbors = this.grid.getNeighbors(column, line);
        let count = 0;

        for (let a = neighbors.length - 1; a >= 0; a--) {
            if (neighbors[a].value === Square.VALUE.mine) {
                count++;
            }
        }

        return count;
    }

    private mouseMove(event: MouseEvent) {
        const { x, y } = eventPosition(event);
        const position = this.grid.toGrid(x, y);

        let square;

        try {
            square = this.grid.get(position.column, position.line);
        } catch {
            return;
        }

        if (!square || square.state === Square.STATE.revealed) {
            if (
                this.selected &&
                this.selected.state !== Square.STATE.revealed
            ) {
                this.selected.setMouseOver(false);
                this.selected = null;
            }
        } else {
            if (this.selected !== square) {
                if (
                    this.selected &&
                    this.selected.state !== Square.STATE.revealed
                ) {
                    this.selected.setMouseOver(false);
                }

                square.setMouseOver(true);

                this.selected = square;
            }
        }
    }

    private mouseClick(event: MouseEvent) {
        const button = event.button;
        const { x, y } = eventPosition(event);
        const position = this.grid.toGrid(x, y);

        let square;

        try {
            square = this.grid.get(position.column, position.line);
        } catch {
            return;
        }

        if (
            this.hasEnded ||
            !square ||
            square.state === Square.STATE.revealed
        ) {
            return;
        }

        if (button === Utilities.MouseButton.left) {
            this.revealSquare(square);
        } else if (button === Utilities.MouseButton.right) {
            if (square.state === Square.STATE.hidden) {
                square.setState(Square.STATE.question_mark);
            } else if (square.state === Square.STATE.question_mark) {
                square.setState(Square.STATE.mine_flag);
            } else {
                square.setState(Square.STATE.hidden);
            }

            // the .setState() sets the background to hidden, but when we click we have the mouse over
            square.setMouseOver(true);
        }
    }

    private revealSquare(square: Square) {
        if (square.state === Square.STATE.revealed) {
            return;
        }

        square.setState(Square.STATE.revealed);

        if (square.value === Square.VALUE.mine) {
            this.gameOver(false);
            return;
        }

        // need to reveal all the blank values around it
        if (square.value === Square.VALUE.blank) {
            this.revealAdjacents(square);
        }

        // check if the game is won (when the un-revealed squares are all mines)
        let gameWon = true;

        for (let column = 0; column < this.grid.columns; column++) {
            for (let line = 0; line < this.grid.lines; line++) {
                const element = this.grid.get(column, line);

                if (
                    element.state !== Square.STATE.revealed &&
                    element.value !== Square.VALUE.mine
                ) {
                    gameWon = false;
                    break;
                }
            }
        }

        if (gameWon) {
            this.gameOver(true);
        }
    }

    private revealAdjacents(square: Square) {
        const adjacents = this.grid.getNeighbors(
            square.grid_data.column,
            square.grid_data.line,
        );

        for (let a = adjacents.length - 1; a >= 0; a--) {
            const adjacent = adjacents[a];

            if (adjacent.state !== Square.STATE.revealed) {
                adjacent.setState(Square.STATE.revealed);

                // recursively reveal the adjacents of blank squares
                if (adjacent.value === Square.VALUE.blank) {
                    this.revealAdjacents(adjacent);
                }
            }
        }
    }

    private revealAllMines() {
        for (let column = 0; column < this.grid.columns; column++) {
            for (let line = 0; line < this.grid.lines; line++) {
                const square = this.grid.get(column, line);

                if (square.value === Square.VALUE.mine) {
                    square.setState(Square.STATE.revealed);
                }
            }
        }
    }

    private gameOver(hasWon: boolean) {
        this.hasEnded = true;
        TIMER.stop();
        this.revealAllMines();

        let text;

        if (hasWon) {
            text = "You Won! " + TIMER.getTimeString() + "!";

            Game.HighScore.add(this.difficulty, TIMER.getTimeSeconds());
        } else {
            text = "Game Over! You Lost!";
        }

        const canvasContainer = Game.getCanvasContainer();

        const button = new Game.Html.Button({
            value: "Restart",
            callback: restart,
        });
        const message = new Game.Message({
            body: text,
            container: canvasContainer,
            background: true,
            buttons: button,
        });
        this.onExit(() => message.clear());
    }
}

function showHighScores() {
    const canvasContainer = Game.getCanvasContainer();

    const difficulties = ["beginner", "intermediate", "advanced"];
    const length = difficulties.length;

    const table = document.createElement("table");
    let tr, td;

    for (let a = 0; a < length; a++) {
        const difficultyName = difficulties[a];
        let scores = Game.HighScore.get(difficultyName);
        tr = document.createElement("tr");

        td = document.createElement("td");
        td.textContent = difficultyName;

        tr.appendChild(td);

        if (!scores) {
            scores = [];
        }

        for (let b = 0; b < MAX_SCORES_SAVED; b++) {
            td = document.createElement("td");

            const scoreValue = scores[b];

            if (typeof scoreValue !== "undefined") {
                td.textContent = scoreValue + "s";
            } else {
                td.textContent = "-";
            }

            tr.appendChild(td);
        }

        table.appendChild(tr);
    }

    const close = new Game.Html.Button({
        value: "Close",
        callback: function (_button) {
            highScore.clear();
        },
    });

    const highScore = new Game.Message({
        body: table,
        container: canvasContainer,
        background: true,
        modal: true,
        closeOnEscape: true,
        buttons: close,
    });
}
