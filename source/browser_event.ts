// Inside a shadow root, window.event can be missing or refer to an outer event.
let dispatching: readonly Event[] = [];

// A page listener can call click() from a keydown. The browser can also run a microtask between two listeners of
// one click. In either case the outer event is still on its way, even outside the engine's listener.
const captured = new Set<Event>();
let release: number;
const inputs = [
    "keydown",
    "keyup",
    "click",
    "mousedown",
    "mouseup",
    "pointerdown",
    "pointerup",
    "pointercancel",
];

function captureInput(event: Event) {
    // A microtask would be too early to release the references. The event phase tells us when dispatch has ended.
    if (!captured.size) release = window.setTimeout(() => captured.clear(), 0);
    captured.add(event);
}

/** A menu can start before the canvas. Register the same capture listener in either order. */
export function watchInputs() {
    if (typeof window === "undefined") return;
    for (const type of inputs)
        window.addEventListener(type, captureInput, true);
}

export function stopWatchingInputs() {
    for (const type of inputs)
        window.removeEventListener(type, captureInput, true);
    if (captured.size) window.clearTimeout(release);
    captured.clear();
}

/** Keep the actual event while the engine calls game code. Listeners can dispatch other events synchronously. */
export function trackEvent<T extends Event>(listener: (event: T) => void) {
    return function (this: unknown, event: T) {
        const previous = dispatching;
        dispatching = [...previous, event];
        try {
            listener.call(this, event);
        } finally {
            dispatching = previous;
        }
    };
}

/** The events on their way: more than one when a listener dispatches another, like a key that calls `click()`. */
export function currentEvents(): ReadonlySet<Event> {
    const events = new Set(dispatching);
    for (const event of captured) {
        if (event.eventPhase !== Event.NONE) events.add(event);
    }

    // A game can also call setScene() from a browser listener it installed itself.
    const { event } = globalThis;
    if (event) events.add(event);
    return events;
}
