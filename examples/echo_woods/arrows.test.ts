// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";
import { Arrows } from "./arrows";

let area: HTMLElement;
let arrows: Arrows;

/** The area goes from 100 to 220. */
function send(type: string, clientX = 0, pointerId = 1, button = 0) {
    const event = new MouseEvent(type, { bubbles: true, clientX, button });
    Object.defineProperty(event, "pointerId", { value: pointerId });
    (area.firstElementChild ?? area).dispatchEvent(event);
}
const shown = () =>
    Array.from(area.querySelectorAll(".held"), (arrow) => arrow.textContent);

beforeEach(() => {
    area = document.createElement("div");
    area.innerHTML = "<button>left</button><button>right</button>";
    area.getBoundingClientRect = () => new DOMRect(100, 0, 120, 50);
    area.setPointerCapture = vi.fn();
    arrows = new Arrows(area);
});

test("hold the one under the thumb, until it's lifted", () => {
    expect(arrows.held).toBeNull();
    send("pointerdown", 120);
    expect(arrows.held).toBe("left");
    expect(shown()).toEqual(["left"]);
    expect(area.setPointerCapture).toHaveBeenCalledWith(1);
    send("pointerup", 120);
    expect(arrows.held).toBeNull();
    expect(shown()).toEqual([]);
    send("pointermove", 120);
    expect(arrows.held).toBeNull();
});

test("a thumb that slides over to the other one holds that one", () => {
    send("pointerdown", 200);
    send("pointermove", 165);
    expect(arrows.held).toBe("right");
    send("pointermove", 155);
    expect(arrows.held).toBe("left");
    expect(shown()).toEqual(["left"]);
    send("pointermove", 900); // off the buttons
    expect(arrows.held).toBe("right");
});

test("a second finger takes over, and the first one no longer counts", () => {
    send("pointerdown", 120, 1);
    send("pointerdown", 200, 2);
    expect(arrows.held).toBe("right");
    send("pointermove", 121, 1);
    send("pointerup", 121, 1);
    expect(arrows.held).toBe("right");
    send("pointercancel", 200, 2);
    expect(arrows.held).toBeNull();
});

test("nothing is held after the window loses the focus, or with another mouse button", () => {
    send("pointerdown", 120);
    window.dispatchEvent(new Event("blur"));
    expect(arrows.held).toBeNull();
    send("pointermove", 120);
    expect(arrows.held).toBeNull();
    send("pointerdown", 120, 1, 2);
    expect(arrows.held).toBeNull();
});
