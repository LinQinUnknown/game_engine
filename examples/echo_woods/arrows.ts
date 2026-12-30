/** Touch buttons for left and right, next to each other. A thumb can slide from one to the other. */
export class Arrows {
    /** Where the thumb is. */
    held: "left" | "right" | null = null;
    private pointer: number | null = null;

    /** @param area The element around the left arrow and the right one, in this order. */
    constructor(private readonly area: HTMLElement) {
        area.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) return;

            this.pointer = event.pointerId;
            area.setPointerCapture(event.pointerId);
            this.follow(event);
        });
        area.addEventListener("pointermove", (event) => {
            if (event.pointerId === this.pointer) this.follow(event);
        });
        for (const type of [
            "pointerup",
            "pointercancel",
            "lostpointercapture",
        ] as const) {
            area.addEventListener(type, (event) => {
                if (event.pointerId === this.pointer) this.release();
            });
        }
        window.addEventListener("blur", () => this.release());
    }

    private follow({ clientX }: PointerEvent) {
        const { left, width } = this.area.getBoundingClientRect();

        this.show(clientX < left + width / 2 ? "left" : "right");
    }

    private release() {
        this.pointer = null;
        this.show(null);
    }

    private show(held: Arrows["held"]) {
        const [left, right] = this.area.children;

        this.held = held;
        left.classList.toggle("held", held === "left");
        right.classList.toggle("held", held === "right");
    }
}
