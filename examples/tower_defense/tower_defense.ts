import { Game, eventPosition, exampleRenderer, runOnLoad } from "../shared";
import { Creep } from "./creep";
import { setTowerDefenseState, SQUARE_SIZE } from "./state";
import { Terrain } from "./terrain";
import { Tower } from "./tower";

const MAP_INFO = {
    columns: 16,
    lines: 16,
    positionType: {
        passable: 1,
        blocked: 0,
    },
    start: [
        {
            column: 1,
            line: 0,
        },
        {
            column: 15,
            line: 3,
        },
    ],
    end: {
        column: 13,
        line: 7,
    },
    // '1' means its a passable position
    // '0' means its not passable
    map: [
        [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1],
        [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0],
        [0, 1, 1, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0],
        [0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0],
        [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0],
        [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0],
        [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0],
        [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0],
        [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
};

const CATEGORIES = {
    tower: 1,
    creep: 2,
};

// the menu elements that show/hold the current money and lives
let MENU_MONEY: Game.Html.Value;
let MENU_LIFE: Game.Html.Value;
let MENU_RESTART: Game.Html.Button;

runOnLoad(async function () {
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        renderer: exampleRenderer,
    });

    // initialize the menu
    const menu = new Game.Html.HtmlContainer();

    MENU_LIFE = new Game.Html.Value({
        value: 0,
        preText: "Lives:",
    });
    MENU_MONEY = new Game.Html.Value({
        value: 0,
        preText: "Money:",
    });
    MENU_RESTART = new Game.Html.Button({
        value: "Restart",
        callback: start,
    });

    menu.addChild(MENU_LIFE, MENU_MONEY, MENU_RESTART);
    document.body.appendChild(menu.container);

    start();
});

/** Start a new game. */
function start() {
    Game.setScene(new Play());
}

function add(value: Game.Html.Value, amount: number) {
    value.setValue(value.getValue() + amount);
}

/** One game, until there are no lives left. */
class Play extends Game.Scene {
    // has the path that the creeps need to do to reach the destination
    private readonly path = Game.PathFinding.breadthFirstSearch(
        MAP_INFO.map,
        MAP_INFO.end,
        MAP_INFO.positionType,
    );
    // keeps track of where the towers are added
    private readonly towerGrid = new Game.Grid({
        columns: MAP_INFO.columns,
        lines: MAP_INFO.lines,
    });
    private readonly terrains = new Game.Container();
    private readonly towers = new Game.Container();
    private readonly creeps = new Game.Container();
    private readonly bullets = new Game.Container();
    private creepHealth = 100; // health of the next creeps to be added (it changes overtime)

    override enter() {
        MENU_MONEY.setValue(200);
        MENU_LIFE.setValue(10);

        setTowerDefenseState({
            getNextPosition: (column, line) =>
                this.getNextPosition(column, line),
            addMoney: (amount) => add(MENU_MONEY, amount),
            addLife: (amount) => add(MENU_LIFE, amount),
            gameOver: () => this.checkGameOver(),
        });

        // the order the containers are added, sets the stacking order of the elements (what elements are drawn first, and therefore are below the others)
        this.addElement([
            this.terrains,
            this.towers,
            this.creeps,
            this.bullets,
        ]);

        for (let line = 0; line < MAP_INFO.lines; line++) {
            for (let column = 0; column < MAP_INFO.columns; column++) {
                const terrain = new Terrain({
                    x: SQUARE_SIZE * column + SQUARE_SIZE / 2,
                    y: SQUARE_SIZE * line + SQUARE_SIZE / 2,
                });
                terrain.setPassable(MAP_INFO.map[line][column]);

                this.terrains.addChild(terrain);
            }
        }

        // on click, add a tower (if it is on a valid position)
        this.listen(Game.getCanvasContainer(), "click", (event) =>
            this.addTower(event),
        );

        // add some creeps every second
        this.addToGameLoop(() => this.addCreeps(), { delay: 1 });
        this.addToGameLoop(() => this.fire());
    }

    private getNextPosition(column: number, line: number) {
        const next = this.path[line][column];

        // the creeps only walk on the path, which always leads to the destination
        if (next === null) {
            throw new Error(
                `There's no path from the position ${column}x${line}.`,
            );
        }

        return next;
    }

    /**
     * Add a creep at every spawn position.
     */
    private addCreeps() {
        for (const { column, line } of MAP_INFO.start) {
            this.creeps.addChild(
                new Creep({
                    column,
                    line,
                    health: this.creepHealth,
                    category: CATEGORIES.creep,
                }),
            );
        }

        // increase the creeps health
        this.creepHealth += 15;
    }

    /**
     * Add a tower on click event.
     */
    private addTower(event: MouseEvent) {
        // the game is over, or there isn't the necessary money
        if (this.paused || MENU_MONEY.getValue() < Tower.COST) {
            return;
        }

        const { x, y } = eventPosition(event);
        const column = Math.floor(x / SQUARE_SIZE);
        const line = Math.floor(y / SQUARE_SIZE);

        // check if the position is valid for a tower
        if (
            this.towerGrid.isInGrid(column, line) &&
            this.towerGrid.isEmpty(column, line) && // check if there isn't a tower already there
            MAP_INFO.map[line][column] === 0 // check if this is a position not in the creeps path
        ) {
            const tower = new Tower({
                column: column,
                line: line,
                bulletContainer: this.bullets,
                category: CATEGORIES.tower,
                collidesWith: CATEGORIES.creep,
            });

            this.towers.addChild(tower);
            this.towerGrid.add(tower, column, line);
        }
    }

    /**
     * The towers will attack a creep that is within its range.
     */
    private fire() {
        const towers = this.towers
            .getAllChildren()
            .filter((element): element is Tower => element instanceof Tower);

        for (const tower of towers) {
            if (!tower.weapon.isReady()) {
                continue;
            }

            // fire 1 bullet if the creep is within the tower's range
            const target = this.creeps
                .getAllChildren()
                .find((creep) =>
                    Game.CollisionDetection.circleCircle(
                        tower.x,
                        tower.y,
                        tower.range,
                        creep.x,
                        creep.y,
                        creep.width / 2,
                    ),
                );

            if (target) {
                tower.weapon.fire(target);
            }
        }
    }

    /**
     * Stop the game when there are no lives left, and show a message.
     */
    private checkGameOver() {
        // two creeps can reach the end at the same time
        if (this.paused || MENU_LIFE.getValue() > 0) {
            return;
        }

        this.paused = true;
        MENU_RESTART.setActive(false);

        const message = new Game.Message({
            body: "Game Over!",
            closeOnEscape: false,
            container: Game.getCanvasContainer(),
            background: true,
            modal: true,
            buttons: new Game.Html.Button({
                value: "Ok",
                callback: start,
            }),
        });

        this.onExit(() => {
            message.clear();
            MENU_RESTART.setActive(true);
        });
    }
}
