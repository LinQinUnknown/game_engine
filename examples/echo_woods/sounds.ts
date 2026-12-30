import { Game } from "../shared";
import type { RoomEvent } from "./room";

const RATE = 22050;

/** Short sounds, made once from sine waves. `null` where the browser has no audio. */
export function createSounds() {
    if (!Game.Sound.isAvailable() || typeof AudioBuffer === "undefined") {
        return null;
    }

    const open = notes([440, 660], 0.09);
    const buffers: Record<RoomEvent, AudioBuffer> = {
        jump: sweep(0.14, 260, 520, 0.22),
        land: sweep(0.09, 130, 70, 0.4),
        plate: sweep(0.06, 720, 480, 0.25),
        open,
        close: notes([440, 294], 0.09),
        fall: sweep(0.45, 420, 90, 0.25),
        echoFall: sweep(0.3, 300, 90, 0.12),
        gate: notes([523, 659, 784, 1047], 0.13),
    };
    const rewind = makeRewind();
    let playing: Game.Sound.SoundInstance | null = null;

    return {
        play(events: readonly RoomEvent[]) {
            for (const event of events) Game.Sound.play(buffers[event]);
        },
        /** Play a quiet loop while the room goes back in time. */
        setRewinding(rewinding: boolean) {
            if (rewinding && !playing) {
                playing = Game.Sound.play(rewind, { loop: true, volume: 0.5 });
            } else if (!rewinding && playing) {
                playing.stop();
                playing = null;
            }
        },
    };
}

function sample(seconds: number, tone: (time: number) => number) {
    const length = Math.round(RATE * seconds);
    const buffer = new AudioBuffer({ sampleRate: RATE, length });
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i++) data[i] = tone(i / RATE);

    return buffer;
}

/** A tone that goes from a frequency to another one, and fades out. */
function sweep(seconds: number, from: number, to: number, volume: number) {
    return sample(seconds, (time) => {
        const part = time / seconds;
        const turns = time * (from + ((to - from) * part) / 2);

        return (
            Math.sin(2 * Math.PI * turns) *
            Math.min(1, time * 400) *
            (1 - part) ** 2 *
            volume
        );
    });
}

/** Some notes, one after the other. Each one fades out before the next. */
function notes(frequencies: readonly number[], seconds: number) {
    return sample(frequencies.length * seconds, (time) => {
        const index = Math.min(
            frequencies.length - 1,
            Math.floor(time / seconds),
        );
        const since = time - index * seconds;

        return (
            Math.sin(2 * Math.PI * since * frequencies[index]) *
            Math.min(1, since * 400) *
            (1 - since / seconds) ** 2 *
            0.2
        );
    });
}

/** Notes that swell and stop, like a sound played backwards. */
function makeRewind() {
    const seconds = 0.125;

    return sample(4 * seconds, (time) => {
        const since = time % seconds;
        const frequency = [320, 240, 280, 200][Math.floor(time / seconds) % 4];

        return (
            Math.sin(2 * Math.PI * since * frequency) *
            (since / seconds) ** 3 *
            Math.min(1, (seconds - since) * 200) *
            0.18
        );
    });
}
