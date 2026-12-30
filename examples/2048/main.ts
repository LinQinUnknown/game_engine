import { Game, exampleRenderer, runOnLoad } from "../shared";
import { Play } from "./play";

runOnLoad(async function () {
    await Game.init({
        container: document.body,
        width: 400,
        height: 400,
        pointerEvents: { elements: false, preventScroll: true },
        label: "2048. Slide the blocks with the arrow keys, WASD or a swipe.",
        renderer: exampleRenderer,
    });

    Game.getCanvas().getHtmlCanvasElement().style.maxWidth = "100%";
    Game.setScene(new Play());
});
