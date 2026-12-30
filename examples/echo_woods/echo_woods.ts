import { Game, exampleRenderer, runOnLoad } from "../shared";
import { Arrows } from "./arrows";
import { Room } from "./room";
import { Run, describeResult } from "./run";
import { RoomScene } from "./scene";
import { createSounds } from "./sounds";
import "./echo_woods.css";

const WIDTH = 640;
const HEIGHT = 360;

runOnLoad(async () => {
    const panel = document.createElement("main");
    panel.className = "EchoWoods";
    panel.innerHTML = `
        <header>
            <strong></strong>
            <nav aria-label="Rooms"></nav>
        </header>
        <div class="room"></div>
        <div class="touch">
            <div class="arrows">
                <button type="button" aria-label="Left">◀&#xFE0E;</button>
                <button type="button" aria-label="Right">▶&#xFE0E;</button>
            </div>
            <button type="button" data-action="rewind">Rewind</button>
            <button type="button" data-action="down">Drop</button>
            <button type="button" data-action="jump">Jump</button>
        </div>
        <p class="help" role="status"></p>
        <footer>
            <span class="keys"></span>
            <button type="button" class="sound" aria-pressed="true">Sound</button>
            <button type="button" class="restart">Restart</button>
        </footer>`;
    document.body.append(panel);

    const title = panel.querySelector("strong");
    const nav = panel.querySelector("nav");
    const field = panel.querySelector<HTMLElement>(".room");
    const area = panel.querySelector<HTMLElement>(".arrows");
    const help = panel.querySelector(".help");
    const legend = panel.querySelector(".keys");
    const sound = panel.querySelector<HTMLButtonElement>(".sound");
    const restart = panel.querySelector<HTMLButtonElement>(".restart");
    if (!title || !nav || !field || !area || !help) return;
    if (!legend || !sound || !restart) return;

    await Game.Keyboard.loadLayout();
    await Game.init({
        container: field,
        width: WIDTH,
        height: HEIGHT,
        renderer: exampleRenderer,
        backgroundColor: "#18242b",
        label: "Echo Woods, a platformer in which you can go back in time.",
    });
    Game.setFixedTimestep(1 / 60);

    const preload = new Game.Preload({ saveGlobal: true });
    await preload.loadManifest(
        [
            { id: "tiles.png", path: "tiles.png" },
            { id: "tiles.json", path: "tiles.json" },
            { id: "room_1", path: "room_1.json" },
            { id: "room_2", path: "room_2.json" },
            { id: "room_3", path: "room_3.json" },
            { id: "room_4", path: "room_4.json" },
            { id: "room_5", path: "room_5.json" },
        ],
        "../assets/echo_woods/",
    );

    const input = new Game.Input(
        {
            left: ["KeyA", "ArrowLeft", "GamepadLeft", "GamepadLeftStickLeft"],
            right: [
                "KeyD",
                "ArrowRight",
                "GamepadRight",
                "GamepadLeftStickRight",
            ],
            jump: ["Space", "KeyW", "ArrowUp", "GamepadA"],
            down: ["KeyS", "ArrowDown", "GamepadDown", "GamepadLeftStickDown"],
            rewind: ["KeyR", "ShiftLeft", "GamepadLB", "GamepadX"],
            restart: ["Backspace", "GamepadBack"],
        },
        { requireFreshPress: true },
    );
    type Action = Parameters<typeof input.isHeld>[0];

    // They're only shown for touch, see the CSS.
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const arrows = new Arrows(area);
    for (const action of ["rewind", "down", "jump"] as const) {
        const button = panel.querySelector<HTMLElement>(
            `[data-action="${action}"]`,
        );
        if (button) input.bindButton(action, button);
    }

    const label = (action: Action, index = 0) =>
        Game.Keyboard.getKeyLabel(input.getKeys(action)[index]);
    const rooms = await Promise.all(
        [
            {
                name: "Path",
                help: "Reach the light. Fell down? Time goes back by itself.",
            },
            {
                name: "Hold",
                help: `Stand on the plate for a while. Then hold ${touch ? "Rewind" : label("rewind")}, let go, and run to the door.`,
            },
            {
                name: "Step up",
                help: "Too high? Wait below it, go back in time, and stand on your echo.",
            },
            {
                name: "Relay",
                help: "Your echo can do more than one thing. Show it the whole way.",
            },
            {
                name: "Two jobs",
                help: "One echo, two jobs.",
            },
        ].map(async (texts, index) => ({
            ...texts,
            ...(await loadRoom(`room_${index + 1}`)),
        })),
    );

    legend.textContent = [
        `${label("left")} ${label("right")} or ${label("left", 1)} ${label("right", 1)}: move`,
        `${label("jump")}: jump`,
        `${label("down")}: drop`,
        `hold ${label("rewind")}: go back in time`,
    ].join(" · ");

    const buttons = rooms.map((_, index) => {
        const button = document.createElement("button");

        button.type = "button";
        button.textContent = `Room ${index + 1}`;
        button.onclick = () => open(index);
        nav.append(button);

        return button;
    });
    restart.textContent = touch ? "Restart" : `Restart (${label("restart")})`;
    restart.onclick = () => rooms[current].run.restart();
    // Otherwise Space clicks the button again instead of jumping.
    panel.addEventListener("click", ({ target }) => {
        if (target instanceof HTMLButtonElement) target.blur();
    });

    const sounds = createSounds();
    sound.hidden = !sounds;
    sound.onclick = () => {
        const on = sound.getAttribute("aria-pressed") !== "true";

        sound.setAttribute("aria-pressed", String(on));
        Game.Sound.setGlobalGain(on);
    };

    let steps = 0; // since the first key
    let current = 0;
    let scene: RoomScene | null = null;

    const open = (index: number) => {
        const { name, help: text, run, images } = rooms[index];

        current = index;
        run.restart();
        scene = new RoomScene(run, images);
        Game.setScene(scene);
        title.textContent = name;
        help.textContent = text;
        buttons.forEach((button, at) => {
            if (at === index) button.setAttribute("aria-current", "page");
            else button.removeAttribute("aria-current");
        });
    };

    function finish() {
        const rewinds = rooms.reduce((sum, { run }) => sum + run.rewinds, 0);
        const body = document.createElement("div");
        const result = document.createElement("strong");

        result.textContent = describeResult(steps, rewinds);
        body.append("You found the way out", result);

        const message = new Game.Message({
            body,
            label: "You found the way out",
            container: Game.getCanvasContainer(),
            background: true,
            modal: true,
            buttons: new Game.Html.Button({
                value: "Play again",
                callback: () => {
                    message.clear();
                    steps = 0;
                    for (const { run } of rooms) run.rewinds = 0;
                    open(0);
                },
            }),
        });
    }

    // A quick tap can be over before the step, so it counts as well.
    const isDown = (action: Action) =>
        input.isHeld(action) || input.wasPressed(action);

    Game.addToGameLoop(() => {
        const { run } = rooms[current];
        if (run.room.finished) return; // the message is open

        if (input.wasPressed("restart")) run.restart();

        const keys = {
            left: isDown("left") || arrows.held === "left",
            right: isDown("right") || arrows.held === "right",
            jump: isDown("jump"),
            down: isDown("down"),
        };
        const events = run.update(keys, isDown("rewind"));

        if (steps > 0 || Object.values(keys).includes(true)) steps++;
        scene?.update();
        sounds?.play(events);
        sounds?.setRewinding(run.rewinding);

        if (!events.includes("gate")) return;
        if (current + 1 < rooms.length) open(current + 1);
        else finish();
    });

    open(0);
});

async function loadRoom(id: string) {
    const map = Game.parseTiledMap(Game.Preload.requireJson(id), {
        tileSets: { "tiles.json": Game.Preload.requireJson("tiles.json") },
    });
    const images = await Promise.all(
        map.tileSets.map(({ tileSet }) =>
            Game.prepareTileSet(
                tileSet,
                Game.Preload.requireImage(tileSet.image),
            ),
        ),
    );

    return { run: new Run(new Room(map)), images };
}
