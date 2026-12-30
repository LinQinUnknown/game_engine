import type { Canvas } from "./canvas.js";
import { Cleanup } from "./cleanup.js";
import type { Container } from "./container.js";
import { Element } from "./element.js";

/** Add a child to its new parent, undoing the insertion if collision registration fails. */
export function appendChild(
    parent: Canvas | Container,
    children: Element[],
    element: Element,
) {
    // Another init() can have taken it off the canvas while its scene is still responsible for it.
    const owner = element._parent_canvas ? null : element._owner_scene;
    element._detachFromParent();
    children.push(element);
    if (parent instanceof Element) element._container = parent;
    else element._parent_canvas = parent;

    try {
        element.resetInterpolation(); // its position is in the new parent's space now
        if (element._parent_canvas || element._container?._attached) {
            element._attach();
        }
    } catch (error) {
        // The detector may have registered part of a container before throwing.
        const cleanup = new Cleanup(error);
        cleanup.attempt(() => parent.removeChild(element));
        if (owner?.active && !element._parent_canvas && !element._container) {
            element._owner_scene = owner;
        }
        cleanup.finish();
    }
}

/**
 * Take the given elements out of a list of children (in place, keeping the order of the others), going through it
 * once (instead of searching it for each element, which takes long with many children).
 *
 * @return The elements that were in the list.
 */
export function takeOut(children: Element[], elements: ReadonlySet<Element>) {
    const removed: Element[] = [];
    let kept = 0;

    for (let a = 0; a < children.length; a++) {
        const child = children[a];

        if (elements.has(child)) {
            removed.push(child);
        } else {
            children[kept++] = child;
        }
    }

    children.length = kept;

    return removed;
}
