type DividerDrag<Value> = {
    axis: 'h' | 'v';
    track: (move: MouseEvent) => Value | null | undefined;
    commit: (value: Value) => void;
    commitOnRelease?: boolean;
};

/**
 * Resize directly in track. Small panels persist once per frame. A docked
 * split waits for release because its commit renders the entire workspace.
 */
export function startDividerDrag<Value>(event: { preventDefault(): void; currentTarget: Element }, { axis, track, commit, commitOnRelease }: DividerDrag<Value>) {
    event.preventDefault();
    // The divider can sit in a torn-off window, whose mouse events never reach
    // this module's document: the drag listens on the divider's own.
    const doc = event.currentTarget.ownerDocument;
    const view = doc.defaultView || window;
    // A plain `body { cursor }` loses to any element under the pointer that
    // sets its own, so the cursor flickers as the drag crosses the plots and
    // the toolbars. The class wins everywhere, as layer dragging already does.
    const resizing = `tf-split-resizing-${axis}`;
    let latest: Value | null = null;
    let committed: Value | null = null;
    let frame = 0;

    const flush = () => {
        frame = 0;
        if (latest === null || latest === committed) return;
        committed = latest;
        commit(latest);
    };
    const onMove = (move: MouseEvent) => {
        const next = track(move);
        if (next === null || next === undefined) return;
        latest = next;
        if (!commitOnRelease && !frame) frame = view.requestAnimationFrame(flush);
    };
    const onUp = () => {
        doc.removeEventListener('mousemove', onMove);
        doc.removeEventListener('mouseup', onUp, true);
        view.removeEventListener('blur', onUp);
        if (frame) view.cancelAnimationFrame(frame);
        doc.documentElement.classList.remove(resizing);
        flush();
    };

    doc.documentElement.classList.add(resizing);
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp, true);
    view.addEventListener('blur', onUp);
}
