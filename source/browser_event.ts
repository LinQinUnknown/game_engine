// Inside a shadow root, window.event can be missing or refer to an outer event.
let dispatching: Event | undefined;

/** Keep the actual event while the engine calls game code. Listeners can dispatch other events synchronously. */
export function trackEvent<T extends Event>(listener: (event: T) => void) {
    return function (this: unknown, event: T) {
        const previous = dispatching;
        dispatching = event;
        try {
            listener.call(this, event);
        } finally {
            dispatching = previous;
        }
    };
}

export function currentEvent() {
    // A game can also call setScene() from a browser listener it installed itself.
    return dispatching ?? globalThis.event;
}
