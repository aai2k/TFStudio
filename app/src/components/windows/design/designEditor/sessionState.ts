import { useLayoutEffect, useRef, useState, type UIEvent } from 'react';
import { createWindowSession } from '../../windowSession.js';
import type { ClipboardLayer } from './layerClipboard.js';
import { LAYER_THICKNESS_COLUMNS } from './layerTableLayout.js';

// Switching tabs or designs restores the editing choices for each design.
export const designEditorSession = createWindowSession<{ activeSide: string; selectedLayerId: string | null; activeColumn: string; keepPhysical: boolean }>({
    activeSide: 'front',
    selectedLayerId: null,
    activeColumn: LAYER_THICKNESS_COLUMNS[0]!.unit,
    keepPhysical: false,
}, { scope: 'design' });

// Keep surviving members of a multi-selection after layer edits. Only the
// destination's own focused layer is selected when changing designs.
export function selectedLayerIds(current: Set<string>, rows: { id: string }[], focus: string | null, switched: boolean) {
    const valid = new Set(rows.map(row => row.id));
    const next = new Set(switched ? [] : [...current].filter(id => valid.has(id)));
    if (focus && valid.has(focus)) next.add(focus);
    return next.size === current.size && [...next].every(id => current.has(id)) ? current : next;
}

// Imported designs can share layer IDs. Keep the viewport and clipboard,
// but reset a table with a cell editor or dialog before another design can
// use its controls. Selecting whole rows needs no new controls.
export function useLayerTableSession(designId: string) {
    const clipboardRef = useRef<ClipboardLayer[]>([]);
    const cellTextRef = useRef('');
    const scrollRef = useRef<HTMLDivElement>(null);
    const offset = useRef({ top: 0, left: 0 });
    const [owner, setOwner] = useState<string | null>(null);
    const [key, setKey] = useState(0);
    if (owner !== null && owner !== designId) {
        setOwner(null);
        setKey(key + 1);
    }

    useLayoutEffect(() => {
        const viewport = scrollRef.current!;
        if (offset.current.top) viewport.scrollTop = offset.current.top;
        if (offset.current.left) viewport.scrollLeft = offset.current.left;
    }, [key]);

    const onScroll = ({ currentTarget }: UIEvent<HTMLDivElement>) => {
        offset.current.top = currentTarget.scrollTop;
        offset.current.left = currentTarget.scrollLeft;
    };
    return { key, setOwner, clipboardRef, cellTextRef, scrollRef, onScroll };
}
