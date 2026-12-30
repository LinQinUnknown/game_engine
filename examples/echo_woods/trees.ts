import { Game } from "../shared";

export interface TreesArgs {
    color: string;
    /** How far away they are (see `Element.parallax`). */
    parallax: number;
    /** How far they go, in pixels. */
    width: number;
    /** The bottom of the trunks. */
    height: number;
    seed: number;
}

interface Tree {
    readonly x: number;
    readonly top: number; // the middle of its crown
    readonly trunk: number;
    readonly crown: number;
}

const GAP = 95; // between two trees, more or less

/** A row of plain trees in one color. The same seed gives the same trees. */
export class Trees extends Game.Element {
    private readonly args: TreesArgs;
    private readonly trees: readonly Tree[];

    constructor(args: TreesArgs) {
        super({});

        const { width, height, parallax, seed } = args;
        const random = Game.seededRandom(seed);
        const between = (from: number, to: number) =>
            from + random.next() * (to - from);
        const trees: Tree[] = [];

        for (let x = between(0, GAP); x < width + GAP; x += GAP) {
            const crown = between(26, 46);

            trees.push({
                x: x + between(-25, 25),
                top: between(0.18, 0.5) * height,
                trunk: crown * 0.3,
                crown,
            });
        }

        this.args = args;
        this.trees = trees;
        this.parallax = parallax;
    }

    override updateVertices() {
        this.vertices = null;
    }

    drawElement(renderer: Game.Renderer) {
        const { color, height } = this.args;

        renderer.save();
        this._applyTransform(renderer);

        for (const { x, top, trunk, crown } of this.trees) {
            renderer.fillRect(x - trunk / 2, top, trunk, height - top, color);
            renderer.fillCircle(x, top - crown * 0.45, crown, color);
            renderer.fillCircle(
                x - crown * 0.7,
                top + crown * 0.2,
                crown * 0.75,
                color,
            );
            renderer.fillCircle(
                x + crown * 0.7,
                top + crown * 0.2,
                crown * 0.75,
                color,
            );
        }

        renderer.restore();
    }

    clone() {
        const element = new Trees(this.args);
        this._copyPropertiesTo(element);

        return element;
    }
}
