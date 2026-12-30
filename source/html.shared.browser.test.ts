import { expect, test } from "vitest";
import { Range } from "./html";

test("a formatted slider and its thumb agree for a fractional minimum", () => {
    const slider = new Range({
        min: 0.5,
        max: 9.5,
        step: 1,
        value: 1.5,
        format: (value) => value + "s",
    });
    try {
        const input = slider.container.querySelector("input");
        const check = (value: number) => {
            expect(slider.getValue()).toBe(value);
            expect(input?.valueAsNumber).toBe(value);
            expect(input?.getAttribute("aria-valuetext")).toBe(value + "s");
            expect(input?.nextElementSibling?.textContent).toBe(value + "s");
        };
        check(1.5);
        slider.setValue(3.5);
        check(3.5);
        slider.setValue(12);
        check(9.5);
    } finally {
        slider.clear();
    }
});
