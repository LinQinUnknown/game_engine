import { Game, exampleRenderer, runOnLoad } from "../shared";
import { Start } from "./scenes";

runOnLoad(async function () {
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        renderer: exampleRenderer,
        label: "Snake. Space starts the game, WASD or the arrow keys steer, and P pauses.",
    });
    Game.setScene(new Start());
});
