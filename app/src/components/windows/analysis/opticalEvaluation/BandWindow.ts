import { GEAR } from '../chrome/popover.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { AppShortcut } from '../../../../hooks/useAppCommands.js';
import { PopoutWindow } from '../../../docking/PopoutWindow.js';
import { useWindowVisible } from '../../windowVisibility.js';
import type { electronApi } from '../../../../backend/electronApi.js';
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';

import './bandWindow.css';

declare const React: typeof import('react');
const { createElement: h, useLayoutEffect, useRef, useState } = React;

type Point = { x: number; y: number };
type Props = {
    open: boolean; title: string; settingsLabel: string; closeLabel: string; settings: boolean; working?: string;
    toggleSettings: () => void; close: () => void; children?: ReactNode;
};
const gutter = 6;
const width = 258;
const topInset = 38;
type Bridge = Pick<typeof electronApi, 'openMeasureWindow' | 'platform' | 'nativeWindowDrag'>;
type MeasureWindow = typeof window & NonNullable<ReturnType<Bridge['openMeasureWindow']>>;

function withinView(point: Point, panel: HTMLElement): Point {
    const view = panel.ownerDocument.defaultView!;
    const scale = view.devicePixelRatio || 1;
    // Keep the text on the same pixel grid at fractional display scaling.
    const snap = (value: number) => Math.round(value * scale) / scale;
    return {
        x: snap(Math.max(gutter, Math.min(point.x, view.innerWidth - panel.offsetWidth - gutter))),
        y: snap(Math.max(gutter, Math.min(point.y, view.innerHeight - panel.offsetHeight - gutter))),
    };
}

function initialPosition(plot: HTMLElement) {
    const { right, top } = plot.getBoundingClientRect();
    return { x: right - width - gutter, y: top + topInset };
}

function useBandWindowPosition(open: boolean) {
    const panel = useRef<HTMLElement>(null);
    const stopDrag = useRef<(() => void) | null>(null);
    const [position, setPosition] = useState<Point | null>(null);
    useLayoutEffect(() => {
        const node = panel.current;
        if (!open || !node) return;
        const fit = () => setPosition(previous => {
            const next = withinView(previous ?? initialPosition(node.parentElement!), node);
            return previous?.x === next.x && previous.y === next.y ? previous : next;
        });
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(node);
        observer.observe(node.ownerDocument.documentElement);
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
            if (cursor.buttons & 1) setPosition(withinView({ x: cursor.clientX - anchor.x, y: cursor.clientY - anchor.y }, node));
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

function fitToReadout(node: HTMLElement, initial?: Point) {
    const view = node.ownerDocument.defaultView as MeasureWindow;
    const limit = (available: number) => { node.style.maxHeight = (available - gutter * 2) + 'px'; };
    const screenLimit = () => limit(view.screen.availHeight);
    screenLimit();
    const stop = view.electronAPI.onWorkHeight(limit);
    view.addEventListener('resize', screenLimit);
    // Only the child document sees layout changes when fields or settings are toggled.
    let height = 0;
    const fit = () => {
        const next = node.offsetHeight;
        if (!next || next === height) return;
        view.electronAPI.fitMeasure(width, next, height === 0 ? initial : undefined);
        height = next;
    };
    fit();
    const observer = new view.ResizeObserver(fit);
    observer.observe(node);
    node.focus({ preventScroll: true });
    return () => {
        observer.disconnect();
        stop();
        view.removeEventListener('resize', screenLimit);
    };
}

function useDesktopSize(panel: RefObject<HTMLElement | null>, active?: boolean, plot?: HTMLElement) {
    const first = useRef(true);
    useLayoutEffect(() => {
        if (!active || !panel.current) return;
        // The plot may have moved since the hidden window was created.
        const point = first.current && plot ? initialPosition(plot) : undefined;
        first.current = false;
        return fitToReadout(panel.current, point);
    }, [panel, active, plot]);
}

type PanelProps = Props & { desktop?: boolean; plot?: HTMLElement };

function ReadoutPanel({ title, settingsLabel, closeLabel, settings, working, toggleSettings, close, children, open, desktop, plot }: PanelProps) {
    const { panel, position, grab } = useBandWindowPosition(!desktop && open);
    const onShortcut = React.useContext(AppShortcut);
    useDesktopSize(panel, desktop && open, plot);
    if (!open) return null;
    function drag(event: ReactMouseEvent<HTMLElement>) {
        if (!desktop) grab(event);
        else if (event.button === 0) {
            event.preventDefault();
            const view = event.currentTarget.ownerDocument.defaultView as MeasureWindow;
            view.electronAPI.startWindowDrag();
        }
    }
    function keyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.key !== 'Escape') {
            if (desktop && !event.defaultPrevented) onShortcut?.(event.nativeEvent);
            return;
        }
        event.stopPropagation();
        if (settings) toggleSettings();
        else close();
    }
    return h('section', {
        className: 'oe-band-window', ref: panel, role: 'dialog', 'aria-label': title,
        tabIndex: -1, onKeyDown: keyDown,
        'data-desktop': desktop, style: { width, left: position?.x, top: position?.y },
    },
        h('header', { className: 'oe-band-title' },
            h('span', { onMouseDown: drag }, title,
                working && h('small', { className: 'oe-band-working tf-delayed-show', role: 'status' }, working)),
            h('button', { type: 'button', title: settingsLabel, 'aria-label': settingsLabel, 'aria-expanded': settings, onClick: toggleSettings }, GEAR),
            h('button', { type: 'button', title: closeLabel, 'aria-label': closeLabel, onClick: close }, tablerIcon('x', 13))),
        h('div', { className: 'oe-band-body' }, children));
}

// WebView2 takes longer to create a window than to draw the readout. Prepare
// it while the plot is idle. Other hosts open on demand and reuse the window.
function useMeasureHost(open: boolean, visible: boolean, prewarm: boolean) {
    const [prepared, setPrepared] = useState(false);
    React.useEffect(() => {
        if (open || !visible) return setPrepared(open);
        if (prepared || !prewarm || !window.requestIdleCallback) return;
        const id = window.requestIdleCallback(() => setPrepared(true));
        return () => window.cancelIdleCallback(id);
    }, [open, visible, prepared, prewarm]);
    return { mounted: open || prepared, reset: () => setPrepared(false) };
}

export function BandWindow(props: Props) {
    const visible = useWindowVisible();
    const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
    const [blocked, setBlocked] = useState(false);
    const api = (window as Window & { electronAPI?: Partial<Bridge> }).electronAPI;
    const open = api?.openMeasureWindow;
    const host = useMeasureHost(props.open, visible, !!open && !blocked && api?.platform === 'win32');
    if (!open || blocked) return h(ReadoutPanel, props);
    const plot = anchor?.parentElement;
    const owner = plot?.ownerDocument.defaultView;
    return h(React.Fragment, null, h('span', { ref: setAnchor, hidden: true }),
        host.mounted && owner && h(PopoutWindow, {
            id: 'measure', title: props.title, visible: visible && props.open,
            onClose: () => { host.reset(); props.close(); }, onBlocked: () => setBlocked(true),
            bounds: { width }, openWindow: features => open(owner, features),
        }, h(ReadoutPanel, { ...props, desktop: true, plot: api?.nativeWindowDrag ? undefined : plot })));
}
