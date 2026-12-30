import * as Utilities from "@drk4/utilities";
import { Game, exampleRenderer, runOnLoad } from "../shared";
import { Block } from "./block";

const SPAWN_VALUES = [2, 4];
const GRID_SIZE = 4; // lines/columns

// duration of the animation
const MOVE_DURATION = 0.1;
const REMOVE_DURATION = 0.1;
const ADD_DURATION = 0.5;

runOnLoad(async function () {
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        renderer: exampleRenderer,
    });

    Game.setScene(new Play());
});

const MOVES: Partial<Record<string, (grid: Game.ElementGrid) => void>> = {
    ArrowLeft: moveLeft,
    a: moveLeft,
    ArrowRight: moveRight,
    d: moveRight,
    ArrowUp: moveUp,
    w: moveUp,
    ArrowDown: moveDown,
    s: moveDown,
};

/** One game, from the first block to the victory or the defeat. */
class Play extends Game.Scene {
    override enter() {
        const gridLength = Block.size * GRID_SIZE;
        const grid = new Game.ElementGrid({
            refX: Game.getCanvas().width / 2 - gridLength / 2 + Block.size / 2,
            squareSize: Block.size,
            columns: GRID_SIZE,
            lines: GRID_SIZE,
            background: { color: "gray", fill: false },
        });

        this.onExit(() => grid.clear()); // the grid adds its background itself
        this.addRandomBlock(grid);
        this.listen(document.body, "keyup", ({ key }) => {
            const move = MOVES[key];

            if (move) {
                move(grid);
                this.checkGameState(grid);
            }
        });
    }

    private addRandomBlock(grid: Game.ElementGrid) {
        const position = grid.getRandomEmptyPosition();

        if (!position) {
            return;
        }

        const valueIndex = Utilities.getRandomInt(0, SPAWN_VALUES.length - 1);
        const block = new Block({ value: SPAWN_VALUES[valueIndex] });

        block.opacity = 0;
        this.addElement(block);
        grid.add(block, position.column, position.line);

        new Game.Tween(block).to({ opacity: 1 }, ADD_DURATION).start();
    }

    /**
     * Check after every move, to see if the game has ended, and if not, add a new block.
     */
    private checkGameState(grid: Game.ElementGrid) {
        const gameEnded = hasGameEnded(grid);

        if (gameEnded === 0) {
            this.addRandomBlock(grid);
            return;
        }

        const canvas = Game.getCanvas();

        // it isn't part of the scene, so it's still there when the next game starts
        Game.addElement(
            new Game.Text({
                x: canvas.width / 2,
                y: canvas.height,
                text: `Game has ended. ${gameEnded === 1 ? "Victory!" : "Defeat!"}`,
                textAlign: "center",
                textBaseline: "bottom",
                timeout: 2,
            }),
        );
        Game.setScene(new Play());
    }
}

/**
 * Fade out a block that was combined into another, then destroy it.
 */
function removeBlock(block: Block) {
    new Game.Tween(block)
        .to({ opacity: 0 }, REMOVE_DURATION)
        .call(() => block.destroy())
        .start();
}

function moveLeft(grid: Game.ElementGrid) {
    const columns = grid.columns;
    const lines = grid.lines;

    let line, column;
    let block;

    // combine
    for (line = 0; line < lines; line++) {
        let firstBlock = null;

        for (column = columns - 1; column >= 0; column--) {
            block = grid.get(column, line);

            if (block !== null) {
                if (firstBlock === null) {
                    firstBlock = block;
                } else {
                    if (firstBlock.value === block.value) {
                        block.setValue(firstBlock.value * 2);

                        grid.remove(
                            firstBlock.grid_data.column,
                            firstBlock.grid_data.line,
                        );
                        removeBlock(firstBlock);
                        break; // only one combination per line
                    } else {
                        firstBlock = block;
                    }
                }
            }
        }
    }

    // count and move
    // loop in the opposite direction
    for (line = 0; line < lines; line++) {
        let position = 0;

        for (column = position; column < columns; column++) {
            block = grid.get(column, line);

            if (block !== null) {
                grid.move(
                    block.grid_data.column,
                    block.grid_data.line,
                    position,
                    line,
                    MOVE_DURATION,
                );

                position++;
            }
        }
    }
}

function moveRight(grid: Game.ElementGrid) {
    const columns = grid.columns;
    const lines = grid.lines;

    let line, column;
    let block;

    // combine
    for (line = 0; line < lines; line++) {
        let firstBlock = null;

        for (column = 0; column < columns; column++) {
            block = grid.get(column, line);

            if (block !== null) {
                if (firstBlock === null) {
                    firstBlock = block;
                } else {
                    if (firstBlock.value === block.value) {
                        block.setValue(firstBlock.value * 2);

                        grid.remove(
                            firstBlock.grid_data.column,
                            firstBlock.grid_data.line,
                        );
                        removeBlock(firstBlock);
                        break; // only one combination per line
                    } else {
                        firstBlock = block;
                    }
                }
            }
        }
    }

    // count and move
    // loop in the opposite direction
    for (line = 0; line < lines; line++) {
        let position = columns - 1;

        for (column = position; column >= 0; column--) {
            block = grid.get(column, line);

            if (block !== null) {
                grid.move(
                    block.grid_data.column,
                    block.grid_data.line,
                    position,
                    line,
                    MOVE_DURATION,
                );

                position--;
            }
        }
    }
}

function moveUp(grid: Game.ElementGrid) {
    const columns = grid.columns;
    const lines = grid.lines;

    let line, column;
    let block;

    // combine
    for (column = 0; column < columns; column++) {
        let firstBlock = null;

        for (line = lines - 1; line >= 0; line--) {
            block = grid.get(column, line);

            if (block !== null) {
                if (firstBlock === null) {
                    firstBlock = block;
                } else {
                    if (firstBlock.value === block.value) {
                        block.setValue(firstBlock.value * 2);

                        grid.remove(
                            firstBlock.grid_data.column,
                            firstBlock.grid_data.line,
                        );
                        removeBlock(firstBlock);
                        break; // only one combination per line
                    } else {
                        firstBlock = block;
                    }
                }
            }
        }
    }

    // count and move
    // loop in the opposite direction
    for (column = 0; column < columns; column++) {
        let position = 0;

        for (line = position; line < lines; line++) {
            block = grid.get(column, line);

            if (block !== null) {
                grid.move(
                    block.grid_data.column,
                    block.grid_data.line,
                    column,
                    position,
                    MOVE_DURATION,
                );

                position++;
            }
        }
    }
}

function moveDown(grid: Game.ElementGrid) {
    const columns = grid.columns;
    const lines = grid.lines;

    let line, column;
    let block;

    // combine
    for (column = 0; column < columns; column++) {
        let firstBlock = null;

        for (line = 0; line < lines; line++) {
            block = grid.get(column, line);

            if (block !== null) {
                if (firstBlock === null) {
                    firstBlock = block;
                } else {
                    if (firstBlock.value === block.value) {
                        block.setValue(firstBlock.value * 2);

                        grid.remove(
                            firstBlock.grid_data.column,
                            firstBlock.grid_data.line,
                        );
                        removeBlock(firstBlock);
                        break; // only one combination per line
                    } else {
                        firstBlock = block;
                    }
                }
            }
        }
    }

    // count and move
    // loop in the opposite direction
    for (column = 0; column < columns; column++) {
        let position = lines - 1;

        for (line = position; line >= 0; line--) {
            block = grid.get(column, line);

            if (block !== null) {
                grid.move(
                    block.grid_data.column,
                    block.grid_data.line,
                    column,
                    position,
                    MOVE_DURATION,
                );

                position--;
            }
        }
    }
}

/*
- win:
    - when there's a block with a 2048 value

- loose:
    - no more empty spaces and no adjacent blocks with the same value

- returns:
    - 0 if game hasn't ended
    - 1 if ended in victory
    - -1 if ended in a loss
 */
function hasGameEnded(grid: Game.ElementGrid) {
    // check if there's a block value of 2048
    const columns = grid.columns;
    const lines = grid.lines;
    let column, line;
    let block;

    for (column = 0; column < columns; column++) {
        for (line = 0; line < lines; line++) {
            block = grid.get(column, line);

            if (block && block.value >= 2048) {
                return 1;
            }
        }
    }

    // check if there's an empty space (if there is, means the game hasn't ended)
    if (grid.getRandomEmptyPosition()) {
        return 0;
    }

    let left, right, up, down;

    // the grid is all filled, need to check if there's adjacent blocks with the same value
    for (column = 0; column < columns; column++) {
        for (line = 0; line < lines; line++) {
            block = grid.get(column, line);

            // check all positions around this one
            try {
                left = grid.get(column - 1, line);
            } catch {
                left = null;
            }

            try {
                right = grid.get(column + 1, line);
            } catch {
                right = null;
            }

            try {
                up = grid.get(column, line - 1);
            } catch {
                up = null;
            }

            try {
                down = grid.get(column, line + 1);
            } catch {
                down = null;
            }

            if (
                (left && left.value === block.value) ||
                (right && right.value === block.value) ||
                (up && up.value === block.value) ||
                (down && down.value === block.value)
            ) {
                return 0;
            }
        }
    }

    return -1;
}
