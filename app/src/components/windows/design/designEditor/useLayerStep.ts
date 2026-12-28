import { stepTargets } from './layerActions.js';
import { useRowEvent } from './useRowEvent.js';
import type { RefObject } from 'react';
declare const React: typeof import('react');
type Props = { designId: string; displayedLayers: Array<{ id: string }>; selectedIds: Set<string>; selectOnly: (id: string) => void;
    moveLayersByStep: (side: string, ids: string[], delta: number, reversed: boolean) => boolean;
    reversed: boolean; side: string; containerRef: RefObject<HTMLElement | null>; reveal: (element: HTMLElement | null, id: string | undefined) => void };

const { useRef } = React;

/**
 * Click handler for the up and down arrows on a layer row, as `(id, delta)`.
 * `reveal(container, id)` scrolls a row into view once it has moved.
 */
export function useLayerStep({
    designId, displayedLayers, selectedIds, selectOnly, moveLayersByStep,
    reversed, side, containerRef, reveal,
}: Props) {
    // A step shifts the rows under a pointer that stays put, so the arrows in
    // the slot just clicked now belong to the neighbour swapped into it. The
    // last step is remembered so that clicking again in place keeps moving the
    // same layers instead of swapping them back.
    const lastStepRef = useRef<{ slot: number; ids: string[] } | null>(null);
    React.useLayoutEffect(() => { lastStepRef.current = null; }, [designId, side]);

    return useRowEvent((id: string, delta: number) => {
        const slot = displayedLayers.findIndex(layer => layer.id === id);
        let ids = stepTargets(id, slot, lastStepRef.current, selectedIds, displayedLayers);
        if (!ids) {
            ids = [id];
            selectOnly(id);
        }
        lastStepRef.current = { slot, ids };
        containerRef.current?.focus();
        if (!moveLayersByStep(side, ids, delta, reversed)) return;
        const lead = delta < 0 ? ids[0] : ids[ids.length - 1];
        requestAnimationFrame(() => reveal(containerRef.current, lead));
    });
}
