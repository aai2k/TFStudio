import { createElement as h, useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Palette } from '../../../constants/colorPalettes.js';
import { startDividerDrag } from '../../ui/dividerDrag.js';
import { observeResize } from '../../ui/observeResize.js';
import { createWindowSession, useWindowSession } from '../windowSession.js';

const panelSize = createWindowSession<{ height: number | null }>({ height: null });
// Keep the heading and a row visible, and leave room for the table above.
const MIN_HEIGHT = 48;
const limit = (px: number, max: number) => Math.round(Math.max(MIN_HEIGHT, Math.min(max, px)));

// Keep short lists compact until the user sizes this copy of the window.
export function HistoryPane({ title, c, initialHeight, children }: {
    title: string; c: Palette; initialHeight: number; children?: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const divider = useRef<HTMLDivElement>(null);
    const [{ height }, setField] = useWindowSession(panelSize, null);
    const save = (px: number | null) => setField('height', px);

    // Flex layout can shrink the visible pane below the requested height.
    useEffect(() => {
        const panel = ref.current!;
        const parent = panel.parentElement!;
        const observer = observeResize(panel, () => {
            if (parent.clientHeight) divider.current?.setAttribute('aria-valuenow',
                String(Math.round(100 * panel.clientHeight / parent.clientHeight)));
        });
        observer?.observe(parent);
        return () => observer?.disconnect();
    }, []);

    function start(event: MouseEvent<HTMLDivElement>) {
        const panel = ref.current;
        if (event.button !== 0 || !panel) return;
        const startY = event.clientY;
        const startHeight = panel.getBoundingClientRect().height;
        const max = (panel.parentElement?.clientHeight ?? 0) / 2;
        startDividerDrag(event, {
            axis: 'v',
            track: move => {
                const next = limit(startHeight + startY - move.clientY, max);
                panel.style.maxHeight = '50%';
                panel.style.height = `${next}px`;
                return next;
            },
            commit: save,
        });
    }

    function adjust(event: KeyboardEvent<HTMLDivElement>) {
        const panel = ref.current;
        if (!panel || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        event.stopPropagation();
        const next = panel.getBoundingClientRect().height + (event.key === 'ArrowUp' ? 24 : -24);
        save(limit(next, (panel.parentElement?.clientHeight ?? 0) / 2));
    }

    return h('div', {
        ref,
        style: {
            display: 'flex', flexDirection: 'column', background: c.panel, overflow: 'hidden',
            height: height ?? undefined, maxHeight: height == null ? `min(${initialHeight}px, 50%)` : '50%',
            minHeight: `min(30%, ${MIN_HEIGHT}px)`,
        },
    },
        h('div', {
            ref: divider, role: 'separator', 'aria-label': title, 'aria-orientation': 'horizontal',
            'aria-valuemax': 50, tabIndex: 0,
            onMouseDown: start, onDoubleClick: () => save(null), onKeyDown: adjust,
            style: { flex: '0 0 5px', cursor: 'row-resize', background: c.border },
            onMouseEnter: e => { e.currentTarget.style.background = c.accent; },
            onMouseLeave: e => { e.currentTarget.style.background = c.border; },
        }),
        h('div', { style: {
            padding: '3px 8px', fontSize: 10, fontWeight: 700, color: c.textDim,
            textTransform: 'uppercase', letterSpacing: '0.05em',
            borderBottom: `1px solid ${c.border}`, flexShrink: 0,
        } }, title),
        h('div', { style: { flex: 1, overflow: 'auto' } }, children),
    );
}
