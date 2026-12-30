/** Finish a group of cleanup operations even when one fails. Throw the first error and report the rest. */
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

    finish() {
        if (!this.errors.length) return;
        for (const error of this.errors.slice(1)) {
            if (typeof reportError === "function") {
                reportError(error);
            } else {
                queueMicrotask(() => {
                    throw error;
                });
            }
        }
        throw this.errors[0];
    }
}
