// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as Sound from "../../source/sound";
import type { RoomEvent } from "./room";
import { createSounds } from "./sounds";

class FakeBuffer {
    private readonly data: Float32Array;
    constructor({ length }: { length: number }) {
        this.data = new Float32Array(length);
    }
    getChannelData() {
        return this.data;
    }
}

const play = vi.spyOn(Sound, "play");
const available = vi.spyOn(Sound, "isAvailable");
const stop = vi.fn();
beforeEach(() => {
    vi.stubGlobal("AudioBuffer", FakeBuffer);
    available.mockReturnValue(true);
    stop.mockReset();
    play.mockReset().mockReturnValue({
        stop,
    } as unknown as Sound.SoundInstance);
});
afterEach(() => vi.unstubAllGlobals());

const EVENTS: RoomEvent[] = [
    "jump",
    "land",
    "plate",
    "open",
    "close",
    "fall",
    "echoFall",
    "gate",
];

test("each event has its own sound, that can be heard and doesn't click at its end", () => {
    const sounds = createSounds();
    sounds?.play(EVENTS);
    expect(play).toHaveBeenCalledTimes(EVENTS.length);
    const buffers = play.mock.calls.map(([buffer]) => buffer);
    expect(new Set(buffers).size).toBe(EVENTS.length);
    for (const buffer of buffers) {
        const data = buffer.getChannelData(0);
        const loudest = data.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
        expect(loudest).toBeGreaterThan(0.05);
        expect(loudest).toBeLessThanOrEqual(1);
        expect(Math.abs(data[0])).toBeLessThan(0.02);
        expect(Math.abs(data[data.length - 1])).toBeLessThan(0.02);
    }
});

test("makes each sound once", () => {
    const sounds = createSounds();
    sounds?.play(["jump"]);
    sounds?.play(["jump"]);
    expect(play.mock.calls[1][0]).toBe(play.mock.calls[0][0]);
});

test("the sound of a rewind plays once, until it's over", () => {
    const sounds = createSounds();
    sounds?.setRewinding(false);
    expect(play).not.toHaveBeenCalled();
    sounds?.setRewinding(true);
    sounds?.setRewinding(true);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][1]).toMatchObject({ loop: true });
    expect(stop).not.toHaveBeenCalled();
    sounds?.setRewinding(false);
    sounds?.setRewinding(false);
    expect(stop).toHaveBeenCalledTimes(1);
    sounds?.setRewinding(true);
    expect(play).toHaveBeenCalledTimes(2);
});

test("there are none without audio", () => {
    available.mockReturnValue(false);
    expect(createSounds()).toBeNull();
});
