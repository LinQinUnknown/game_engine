import { Game } from "../shared";

export class Food extends Game.Rectangle {
    constructor() {
        super({ width: 10, height: 10, color: "red" });
    }
}
