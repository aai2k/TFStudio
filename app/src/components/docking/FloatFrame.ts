// ── Chrome for a torn-off tool window ─────────────────────────────────────────
//
// The window is frameless, like the main one, so this strip is its whole title
// bar: the tool's name on the left, then the window buttons. Dragging it moves
// the window, exactly as a title bar does, and dropping it over the layout
// docks the tool.
//
// The window buttons talk to the main process through the child window's own
// bridge, not this document's, or they would act on the main window.
//
// Wayland owns the move. KWin can also report the two window positions
// needed by the docking compass.

import { ribbonDefaults } from '../../utils/theme/appearance.js';
import { observeResize } from '../ui/observeResize.js';
import { HelpButton } from '../ui/HelpButton.js';
import { desktopWindowBorder } from '../ui/ownerWindow.js';
import { trackFloatDrag } from './floatDrag.js';
import { followNativeDrag } from './waylandDrag.js';
import { TabIcon, WindowTitle } from './TabGroup.js';

import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { Palette } from '../../constants/colorPalettes.ts';
declare const React: typeof import('react');
type Point = { x: number; y: number };
type FloatWindow = Window & { electronAPI?: { windowControl?: (action: string) => void;
    onWindowMaximized?: (callback: () => void) => void; onWindowUnmaximized?: (callback: () => void) => void;
    startWindowDrag?: () => void;
    dragGeometry?: Parameters<typeof followNativeDrag>[2];
    moveWindow?: (move: Point | { end: true }) => void } };
type DockingWords = { dragToMove?: string; dragToDock?: string; dock?: string; minimize?: string; maximize?: string; close?: string };
type Words = { docking?: DockingWords; windowChrome: { help: string } };
const { createElement: h, useState, useEffect } = React;

const CtrlBtn = ({ c, title, danger, onClick, children }: { c: Palette; title: string; danger?: boolean; onClick: () => void; children?: ReactNode }) => {
    const [hov, setHov] = useState(false);
    return h('button', {
        onClick, title,
        onMouseDown: (e) => e.stopPropagation(),
        onMouseEnter: () => setHov(true),
        onMouseLeave: () => setHov(false),
        style: {
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 40, height: '100%', flexShrink: 0,
            border: 'none', padding: 0, outline: 'none', cursor: 'pointer',
            backgroundColor: hov ? (danger ? '#e81123' : c.hover) : 'transparent',
            color: hov && danger ? '#ffffff' : c.text,
            transition: 'background-color 0.15s, color 0.15s',
        }
    }, children);
};

const glyph = (d: string, extra?: ReactNode) => h('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
    h('path', { d, stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    extra);

// The host supplies the display capability before the page starts.
function hasNativeWindowDrag() {
    return typeof window !== 'undefined' && (window as Window & { electronAPI?: { nativeWindowDrag?: boolean } }).electronAPI?.nativeWindowDrag === true;
}

function useTitleDrag(win: FloatWindow | null, dk: DockingWords, onDragOver?: (point: Point) => void,
    onDrop?: (point: Point | null) => void) {
    const stopDrag = React.useRef<(() => void) | undefined>(undefined);
    useEffect(() => () => stopDrag.current?.(), [win]);
    const native = hasNativeWindowDrag();
    const handleStripMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
        if (e.button !== 0 || !win) return;
        e.preventDefault();
        const api = win.electronAPI;
        if (!native) return trackFloatDrag(e, api?.moveWindow, onDragOver, onDrop);
        stopDrag.current?.();
        api?.startWindowDrag?.();
        if (api?.dragGeometry && onDragOver && onDrop) {
            stopDrag.current = followNativeDrag(win, { x: e.clientX, y: e.clientY }, api.dragGeometry, onDragOver, onDrop);
        }
    };

    return { onMouseDown: handleStripMouseDown, title: native ? dk.dragToMove : dk.dragToDock };
}

// WebKit can report a zero viewport until GTK shows a new window. Mount
// the tool at its first real size so its initial plot has room to draw.
// Keep the tool mounted if the window is hidden again.
function useToolViewport(win: FloatWindow | null) {
    const [ready, setReady] = useState(() => win?.innerWidth !== 0 && win?.innerHeight !== 0);
    React.useLayoutEffect(() => {
        if (ready || !win) return;
        const observer = observeResize(win.document.documentElement, () => {
            if (win.innerWidth && win.innerHeight) setReady(true);
        });
        if (!observer) setReady(true);
        return () => observer?.disconnect();
    }, [ready, win]);
    return ready;
}

export function FloatFrame({
    c, t, toolId, title, progress, locale, ribbonStyle = ribbonDefaults.style, win,
    helpAnchor, onDock, onClose, onDragOver, onDrop, children,
}: { c: Palette; t: Words; toolId: string; title: string; progress?: { short: string; description: string }; locale: string; ribbonStyle?: string; win: FloatWindow | null;
    helpAnchor?: string | null; onDock: () => void; onClose: () => void; onDragOver?: (point: Point) => void;
    onDrop?: (point: Point | null) => void; children?: ReactNode }) {
    const dk = (t && t.docking) || {};
    const ready = useToolViewport(win);
    const [isMaximized, setIsMaximized] = useState(false);

    // The child window's own bridge, not this document's: `window.electronAPI`
    // here belongs to the main window and would minimize the wrong thing.
    const control = (action: string) => { try { win?.electronAPI?.windowControl?.(action); } catch (_) {} };

    useEffect(() => {
        if (!win?.electronAPI) return;
        try {
            win.electronAPI.onWindowMaximized?.(() => setIsMaximized(true));
            win.electronAPI.onWindowUnmaximized?.(() => setIsMaximized(false));
        } catch (_) {}
    }, [win]);

    const drag = useTitleDrag(win, dk, onDragOver, onDrop);

    return h('div', {
        style: {
            display: 'flex', flexDirection: 'column',
            width: '100%', height: '100%', overflow: 'hidden',
            border: desktopWindowBorder(c.border),
            backgroundColor: c.panel, color: c.text,
            fontFamily: 'system-ui, -apple-system, sans-serif',
        }
    },
        h('div', {
            ...drag,
            style: {
                display: 'flex', alignItems: 'stretch', flexShrink: 0,
                height: 32, backgroundColor: c.bg,
                borderBottom: `1px solid ${c.border}`,
                userSelect: 'none', fontSize: 12,
                cursor: 'default',
            }
        },
            // The window's name, not a tab. There is one tool in this window and
            // nothing to switch to, so a tab here only makes it look like the
            // layout it just left. Dragging the strip moves the window, and
            // dropping it over the layout is what docks it.
            h('div', {
                title: progress?.description, 'aria-label': progress?.description,
                style: {
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '0 12px', minWidth: 0, color: c.text,
                }
            },
                h(TabIcon, { toolId, ribbonStyle, light: c.light }),
                h(WindowTitle, { title, progress: progress?.short ?? '' })
            ),

            h('div', { style: { flex: 1 } }),

            helpAnchor && h('div', {
                // The strip is the window's drag handle, so anything on it that
                // is not the handle has to keep its own mousedown.
                onMouseDown: (e) => e.stopPropagation(),
                style: {
                    display: 'flex', alignItems: 'center', padding: '0 8px',
                    flexShrink: 0,
                }
            },
                h(HelpButton, { c, anchor: helpAnchor, locale, size: 18, title: t.windowChrome.help })
            ),

            h(CtrlBtn, { c, title: dk.dock || 'Dock back into the layout', onClick: onDock },
                h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none' },
                    h('rect', { x: 0.75, y: 1.75, width: 10.5, height: 8.5, rx: 1, stroke: 'currentColor', strokeWidth: 1 }),
                    h('path', { d: 'M0.75 4.5h10.5M6 4.5v5.75', stroke: 'currentColor', strokeWidth: 1 }))),

            h(CtrlBtn, { c, title: dk.minimize || 'Minimize', onClick: () => control('minimize') },
                glyph('M1 5.5h9')),

            h(CtrlBtn, { c, title: dk.maximize || 'Maximize', onClick: () => control('maximize') },
                isMaximized
                    ? glyph('M3.5 1.5h6v6',
                        h('rect', { x: 0.5, y: 3.5, width: 7, height: 7, stroke: 'currentColor', strokeWidth: 1, fill: 'none' }))
                    : h('svg', { width: 11, height: 11, viewBox: '0 0 11 11', fill: 'none' },
                        h('rect', { x: 0.5, y: 0.5, width: 10, height: 10, stroke: 'currentColor', strokeWidth: 1 }))),

            h(CtrlBtn, { c, title: dk.close || 'Close', danger: true, onClick: onClose },
                glyph('M1 1l9 9M10 1L1 10'))
        ),

        h('div', {
            'data-tutorial-tool': toolId,
            style: { flex: 1, overflow: 'hidden', position: 'relative', backgroundColor: c.panel }
        }, ready && children)
    );
}
