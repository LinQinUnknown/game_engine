import { Game } from "../shared";
import { BODY, type Body } from "./room";
import type { Run } from "./run";
import { Trees } from "./trees";

const JUMP = 40; // moving further than this in a step is another place, not a movement
const PRESSED = 5; // how far a plate goes down
const PAIRS = ["#ffd166", "#c79bff"]; // each plate has the color of its door, and as many dots
const LAYERS = [
    { color: "#1c2a32", parallax: 0.3, seed: 11 },
    { color: "#21323b", parallax: 0.6, seed: 4 },
];

/** The player or the echo: a box, with a mark for where they look. */
class Figure extends Game.Container {
    private readonly eye: Game.Rectangle;

    constructor(color: string, eyeColor: string) {
        const eye = new Game.Rectangle({
            x: 5,
            y: -12,
            width: 6,
            height: 6,
            color: eyeColor,
        });

        super({
            children: [new Game.Rectangle({ ...BODY, color }), eye],
        });
        this.eye = eye;
    }

    show(body: Readonly<Body> | null) {
        const appears = !this.visible;

        this.visible = body !== null;
        if (!body) return;

        const distance = Math.hypot(body.x - this.x, body.y - this.y);

        this.setPosition(body.x, body.y);
        this.eye.x = 5 * body.facing;
        if (appears || distance > JUMP) this.resetInterpolation();
    }
}

/** Draws a room with plain shapes, and the camera that follows the player through it. */
export class Scene {
    private readonly player = new Figure("#f2ead3", "#33454d");
    private readonly echo = new Figure("#5fb4ff", "#e4f3ff");
    private readonly plates: {
        readonly object: Game.TileMapObject;
        readonly shape: Game.Rectangle;
    }[];
    private readonly doors: {
        readonly name: string;
        readonly bars: readonly Game.Rectangle[];
    }[];
    private readonly tint: Game.Rectangle;
    private readonly time: Game.Text;
    private readonly elements: Game.Element[];

    constructor(
        private readonly run: Run,
        images: readonly Game.TileSetImage[],
    ) {
        const canvas = Game.getCanvas();
        const { width, height } = canvas;
        const { map, gate, plates, doors } = run.room;
        const dots: Game.Element[] = [];
        const addDots = (count: number, x: number, y: number) => {
            for (let dot = 0; dot < count; dot++) {
                dots.push(
                    new Game.Circle({
                        x: x + (dot - (count - 1) / 2) * 11,
                        y,
                        radius: 3.5,
                        color: PAIRS[count - 1],
                    }),
                );
            }
        };

        this.echo.opacity = 0.5;
        this.plates = plates.map((object) => {
            const { x, y, width, height, properties } = object;
            const pair = doors.findIndex(
                ({ name }) => name === properties.door,
            );

            addDots(pair + 1, x, y + height / 2 + 14);

            return {
                object,
                shape: new Game.Rectangle({
                    x,
                    y,
                    width,
                    height,
                    color: PAIRS[pair],
                }),
            };
        });
        this.doors = doors.map(({ name, x, y, width, height }, pair) => {
            addDots(pair + 1, x, y - height / 2 - 14);

            return {
                name,
                bars: [-1, 1].map(
                    (side) =>
                        new Game.Rectangle({
                            x: x + side * (width / 2 - 2),
                            y,
                            width: 4,
                            height,
                            color: PAIRS[pair],
                        }),
                ),
            };
        });
        this.tint = new Game.Rectangle({
            x: width / 2,
            y: height / 2,
            width,
            height,
            color: "#3d7bff",
        });
        this.tint.opacity = 0.25;
        this.tint.parallax = 0;
        this.time = new Game.Text({
            x: width / 2,
            y: 20,
            text: "",
            textAlign: "center",
            fontSize: 24,
            color: "white",
        });
        this.time.parallax = 0;

        const glow = new Game.Circle({
            x: gate.x,
            y: gate.y,
            radius: 28,
            color: "#ffe9a8",
        });
        glow.opacity = 0.25;

        this.elements = [
            ...LAYERS.map(
                (layer) =>
                    new Trees({
                        ...layer,
                        // what the camera can show of this layer
                        width: width + (map.width - width) * layer.parallax,
                        height: height + (map.height - height) * layer.parallax,
                    }),
            ),
            glow,
            new Game.Circle({
                x: gate.x,
                y: gate.y,
                radius: 14,
                color: "#ffe066",
            }),
            ...this.plates.map(({ shape }) => shape), // the floor hides the part that's pressed into it
            new Game.TileLayer({ map, layer: "ground", images }),
            ...this.doors.flatMap(({ bars }) => bars),
            ...dots,
            this.echo,
            this.player,
            this.tint,
            this.time,
        ];
        canvas.addChild(...this.elements);

        const camera = new Game.Camera({
            width,
            height,
            bounds: { x: 0, y: 0, width: map.width, height: map.height },
        });

        this.update();
        camera.follow(this.player);
        camera.update(0);
        camera.follow(this.player, { damping: 8 });
        canvas.camera = camera;
    }

    /** Show the room as it is now. */
    update() {
        const { run } = this;
        const { room, rewinding } = run;

        this.player.show(room.player);
        this.echo.show(room.echo);

        for (const { object, shape } of this.plates) {
            shape.y = object.y + (room.isHeld(object.name) ? PRESSED : 0);
        }

        for (const { name, bars } of this.doors) {
            for (const bar of bars) bar.opacity = room.isOpen(name) ? 0.25 : 1;
        }

        this.tint.visible = rewinding && !Game.prefersReducedMotion();
        this.time.visible = rewinding;
        if (rewinding) this.time.text = `◀◀ ${run.secondsLeft.toFixed(1)} s`;
    }

    destroy() {
        for (const element of this.elements) element.destroy();
    }
}
