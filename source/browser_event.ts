// Inside a shadow root, window.event can be missing or refer to an outer event.
let dispatching: readonly Event[] = [];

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
export function currentEvents(): readonly Event[] {
    // A game can also call setScene() from a browser listener it installed itself.
    const { event } = globalThis;

    return event && !dispatching.includes(event)
        ? [...dispatching, event]
        : dispatching;
}
