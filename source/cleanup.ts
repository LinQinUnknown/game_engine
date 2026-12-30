/** Finish a group of cleanup operations even when one fails. */
export class Cleanup {
    private readonly errors: unknown[];

    constructor(...errors: unknown[]) {
        this.errors = errors;
    }

    attempt(callback: () => void) {
        try {
            callback();
        } catch (error) {
            this.errors.push(error);
        }
    }

    /** Throw the first error and report the rest. */
    finish() {
        if (!this.errors.length) return;
        const first = this.errors.shift();
        this.report();
        throw first;
    }

    /** Report the errors without throwing one, when there's more to do. */
    report() {
        for (const error of this.errors.splice(0)) {
            if (typeof reportError === "function") {
                reportError(error);
            } else {
                queueMicrotask(() => {
                    throw error;
                });
            }
        }
    }
}
