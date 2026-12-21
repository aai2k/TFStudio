import type { PointerEvent } from 'react';

declare const React: typeof import('react');
type Drag = { pointerId: number; source: string; target: string | null; after: boolean };
type RowEvent = PointerEvent<HTMLDivElement>;

// The grip holds pointer capture. Use the row geometry so the gaps and
// empty space beyond the last reading are also valid drop locations.
function dropAt(event: RowEvent, source: string) {
    const row = event.currentTarget;
    const { top, bottom, height } = row.getBoundingClientRect();
    if (event.clientY < top - height / 2 || event.clientY > bottom + height / 2) return null;
    const chips = [...row.querySelectorAll<HTMLElement>('[data-monitor-id]')];
    const at = chips.find(chip => event.clientX <= chip.getBoundingClientRect().right) ?? chips.at(-1);
    if (!at?.dataset.monitorId || at.dataset.monitorId === source) return null;
    return { target: at.dataset.monitorId, after: chips.findIndex(chip => chip.dataset.monitorId === source) < chips.indexOf(at) };
}

export function useMonitorDrag(reorder: (source: string, target: string) => void) {
    const [drag, setDrag] = React.useState<Drag | null>(null);
    const start = (event: PointerEvent<HTMLSpanElement>, source: string) => {
        if (event.button !== 0 || drag) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ pointerId: event.pointerId, source, target: null, after: false });
    };
    const move = (event: RowEvent) => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const drop = dropAt(event, drag.source);
        const target = drop?.target ?? null;
        if (target !== drag.target) setDrag({ ...drag, target, after: drop?.after ?? false });
    };
    const finish = (event: RowEvent) => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        setDrag(null);
        const drop = dropAt(event, drag.source);
        if (drop) reorder(drag.source, drop.target);
    };
    const cancel = (event: RowEvent) => {
        if (event.pointerId === drag?.pointerId) setDrag(null);
    };
    return {
        start, source: drag?.source, target: drag?.target, after: drag?.after,
        handlers: { onPointerMove: move, onPointerUp: finish, onPointerCancel: cancel, onLostPointerCapture: cancel },
    };
}
