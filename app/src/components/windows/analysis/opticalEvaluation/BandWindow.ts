import { GEAR } from '../chrome/popover.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';

import './bandWindow.css';

declare const React: typeof import('react');
const { createElement: h, useLayoutEffect, useRef, useState } = React;

type Point = { x: number; y: number };
type Props = {
    open: boolean; title: string; settingsLabel: string; closeLabel: string; settings: boolean; working?: string;
    toggleSettings: () => void; close: () => void; children?: ReactNode;
};
const gutter = 6;

function withinPlot(point: Point, panel: HTMLElement): Point {
    const plot = panel.parentElement!;
    const { left, top } = plot.getBoundingClientRect();
    const scale = panel.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    // Keep the text on the same pixel grid at fractional display scaling.
    const snap = (value: number, origin: number) => Math.round((origin + value) * scale) / scale - origin;
    return {
        x: snap(Math.max(gutter, Math.min(point.x, plot.clientWidth - panel.offsetWidth - gutter)), left),
        y: snap(Math.max(gutter, Math.min(point.y, plot.clientHeight - panel.offsetHeight - gutter)), top),
    };
}

function useBandWindowPosition(open: boolean) {
    const panel = useRef<HTMLElement>(null);
    const stopDrag = useRef<(() => void) | null>(null);
    const [position, setPosition] = useState<Point | null>(null);
    useLayoutEffect(() => {
        const node = panel.current;
        if (!open || !node) return;
        const fit = () => setPosition(previous => {
            const next = withinPlot(previous ?? { x: node.parentElement!.clientWidth, y: 38 }, node);
            return previous?.x === next.x && previous.y === next.y ? previous : next;
        });
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(node);
        observer.observe(node.parentElement!);
        node.focus({ preventScroll: true });
        return () => { observer.disconnect(); stopDrag.current?.(); };
    }, [open]);

    function grab(event: ReactMouseEvent<HTMLElement>) {
        const node = panel.current;
        if (event.button !== 0 || !node || !position) return;
        const doc = node.ownerDocument;
        const anchor = { x: event.clientX - position.x, y: event.clientY - position.y };
        event.preventDefault();
        function stop() {
            doc.removeEventListener('mousemove', move);
            doc.removeEventListener('mouseup', stop);
            stopDrag.current = null;
        }
        const move = (cursor: MouseEvent) => {
            if (cursor.buttons & 1) setPosition(withinPlot({ x: cursor.clientX - anchor.x, y: cursor.clientY - anchor.y }, node));
            else stop();
        };
        stopDrag.current?.();
        stopDrag.current = stop;
        doc.addEventListener('mousemove', move);
        doc.addEventListener('mouseup', stop);
    }
    return {
        panel,
        position,
        grab,
    };
}

export function BandWindow({ open, title, settingsLabel, closeLabel, settings, working, toggleSettings, close, children }: Props) {
    const { panel, position, grab } = useBandWindowPosition(open);
    if (!open) return null;
    function escape(event: KeyboardEvent<HTMLElement>) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (settings) toggleSettings();
        else close();
    }
    return h('section', {
        className: 'oe-band-window', ref: panel, role: 'dialog', 'aria-label': title,
        tabIndex: -1, onKeyDown: escape,
        style: position ? { left: position.x, top: position.y } : { right: gutter, top: 38 },
    },
        h('header', { className: 'oe-band-title' },
            h('span', { onMouseDown: grab }, title,
                working && h('small', { className: 'oe-band-working tf-delayed-show', role: 'status' }, working)),
            h('button', { type: 'button', title: settingsLabel, 'aria-label': settingsLabel, 'aria-expanded': settings, onClick: toggleSettings }, GEAR),
            h('button', { type: 'button', title: closeLabel, 'aria-label': closeLabel, onClick: close }, tablerIcon('x', 13))),
        h('div', { className: 'oe-band-body' }, children));
}
