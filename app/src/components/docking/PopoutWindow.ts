// ── A tool window living in its own top-level OS window ───────────────────────
//
// `window.open` gives a real desktop window the user can drag to a second
// monitor, but it stays in the main window's renderer process, so its document
// is reachable from here and a React portal can render into it. That is the
// whole reason this is a portal and not a second renderer: the torn-off window
// sits inside the same React tree, under the same DesignContext, so the design,
// `isOptimizing` and the analysis settings are literally the same objects. There
// is no snapshot to serialize and nothing to keep in step during a refinement
// that updates several times a second.
//
// What does NOT come across: native `document` listeners registered in the main
// document never see clicks in this window, and renderer-level modals still open
// over the main window. The one exception is the live link's hold, which covers
// this window too (HeldCover).

import { holdKeys, useAppHeld } from '../live/appHold.js';
import { AppShortcut, useAppShortcuts } from '../../hooks/useAppCommands.js';
import { useRefinementF5, WindowShortcutHost } from './windowShortcuts.js';
import { useNativeContextMenu } from '../ui/nativeContextMenu.js';

import type { CSSProperties, ReactNode } from 'react';
declare const React: typeof import('react');
declare const ReactDOM: typeof import('react-dom');
type WindowSize = { width: number; height: number };
type ChildWindow = Window & { electronAPI?: {
    windowControl?: (action: 'close' | 'hide') => void;
    windowReady?: (size?: WindowSize, minSize?: WindowSize, position?: { x: number; y: number }) => void;
    onNativeClose?: (callback: () => void) => () => void;
} };
const { createElement: h, useState, useEffect, useRef } = React;

// Over the window while the live link holds the app: it takes every press,
// and the keyboard is shut out of the window (live/appHold.js).
const HELD_COVER: CSSProperties = {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10004,
    backgroundColor: 'rgba(0,0,0,0.2)',
};

function HeldCover({ win }: { win: Window | null }) {
    useEffect(() => holdKeys(win!), [win]);
    return h('div', { style: HELD_COVER });
}

// The child document starts empty, so it needs the app's stylesheets. Links are
// cloned by their resolved absolute href because the child's own base URL cannot
// resolve the relative ones. Inline <style> blocks are copied verbatim.
function copyStyles(from: Document, to: Document) {
    for (const node of from.querySelectorAll('link[rel="stylesheet"], style')) {
        if (node.tagName === 'LINK') {
            const link = to.createElement('link');
            link.rel = 'stylesheet';
            link.href = (node as HTMLLinkElement).href;
            to.head.appendChild(link);
        } else {
            const style = to.createElement('style');
            style.textContent = node.textContent;
            to.head.appendChild(style);
        }
    }
}

// `window.open('')` gives an about:blank page with no doctype, which Chromium
// renders in quirks mode, while the main window is in standards mode. In quirks
// mode a table takes neither the text colour nor the font size of what it sits
// in, so a cell that sets neither reads black at 16 px in a float while it
// follows the theme docked. Writing a doctype first gives the float the same
// rendering as the main window.
export function startStandardsDocument(doc: Document) {
    doc.open();
    doc.write('<!DOCTYPE html><html><head></head><body></body></html>');
    doc.close();
}

// The active palette reaches the stylesheets as `--tf-*` custom properties set
// on the main document's root element, not as rules, so cloning the stylesheets
// brings everything that reads them and none of the values. Copying the root's
// inline style across is what makes a class-styled control (the menus built on
// the `tf-menu` rules, chiefly) wear the theme in here rather than the hard-coded
// dark fallbacks the rules carry for safety.
export function mirrorRootStyle(from: Document, to: Document) {
    const style = from.documentElement.getAttribute('style');
    if (style) to.documentElement.setAttribute('style', style);
    else to.documentElement.removeAttribute('style');
}

// Screen-space position of a point given in a window's client coordinates.
// `screenX`/`screenY` are the viewport's own offset on the desktop, so no frame
// correction is needed. Both windows report CSS pixels, which is what the caller
// compares a drag in one window against the other's viewport with.
export function toScreenPoint(win: Window, clientX: number, clientY: number) {
    return { x: (win.screenX || 0) + clientX, y: (win.screenY || 0) + clientY };
}

// The reverse: where a screen point falls inside `win`'s viewport. Returns null
// when the point is outside it, which is what "the pointer left this window"
// means for a tear-off or a redock.
export function toClientPoint(win: Window, screenX: number, screenY: number) {
    const x = screenX - (win.screenX || 0);
    const y = screenY - (win.screenY || 0);
    if (x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) return null;
    return { x, y };
}

// A tool sized from its content must measure styled controls before the first reveal.
function pendingStyles(doc: Document) {
    return Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
        .filter(link => !link.sheet)
        .map(link => new Promise<void>(resolve => {
            link.onload = link.onerror = () => resolve();
        }));
}

function mountPortal(win: ChildWindow, controlled: boolean, mount: (node: HTMLDivElement) => void) {
    const doc = win.document;
    const node = doc.createElement('div');
    node.style.cssText = 'width:100vw;height:100vh;display:flex;flex-direction:column;overflow:hidden';
    doc.body.appendChild(node);
    const pending = controlled ? pendingStyles(doc) : [];
    if (!pending.length) mount(node);
    else void Promise.all(pending).then(() => mount(node));
}

// WebKitGTK needs the same logical rectangle at reveal time as window.open.
function openingBounds(bounds: Props['bounds']) {
    return {
        width: Math.round(bounds?.width || 720), height: Math.round(bounds?.height || 520),
        left: Math.round(bounds?.left ?? 120), top: Math.round(bounds?.top ?? 120),
    };
}

function revealWindow(container: HTMLDivElement | null, visible?: boolean, bounds?: Props['bounds'], minSize?: WindowSize) {
    const win = container?.ownerDocument.defaultView as ChildWindow | null | undefined;
    if (win?.closed || !win?.electronAPI?.windowReady) return;
    // Controlled tools size themselves during layout, before this parent effect.
    if (visible !== undefined) {
        if (visible) win.electronAPI.windowReady();
        else win.electronAPI.windowControl?.('hide');
        return;
    }

    // The opener's frame callbacks run even while the native popout is hidden.
    let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
            const { width, height, left, top } = openingBounds(bounds);
            win.electronAPI?.windowReady?.({ width, height }, minSize, { x: left, y: top });
        });
    });
    return () => cancelAnimationFrame(frame);
}

function linkWindowLifetime(win: ChildWindow, onClose?: () => void) {
    // The user closing the OS window closes the tool, and closing the main
    // window has to take its floats with it or they outlive the app.
    let notified = false;
    const closed = () => {
        if (notified) return;
        notified = true;
        onClose?.();
    };
    const stop = win.electronAPI?.onNativeClose?.(closed);
    win.addEventListener('beforeunload', closed);
    const closeOnExit = () => { try { win.close(); } catch (_) {} };
    window.addEventListener('beforeunload', closeOnExit);

    return () => {
        stop?.();
        window.removeEventListener('beforeunload', closeOnExit);
        if (win.closed) return;
        win.removeEventListener('beforeunload', closed);
        // Closing the page does not end the OS window in every host: here it is a window of the
        // desktop that outlives its page as a blank frame, so the host is asked to close it too.
        try { win.electronAPI?.windowControl?.('close'); } catch (_) {}
        try { win.close(); } catch (_) {}
    };
}

function usePopoutInput(container: HTMLDivElement | null) {
    const shortcuts = React.useContext(WindowShortcutHost);
    const view = container?.ownerDocument.defaultView ?? null;
    useAppShortcuts(view?.document, React.useContext(AppShortcut));
    useRefinementF5(view, shortcuts?.dispatch);
    useNativeContextMenu(view?.document);
    return { view, shortcuts };
}

type Props = {
    id: string; title: string; bounds?: { width?: number; height?: number; left?: number; top?: number } | null;
    minSize?: WindowSize; background?: string; onClose?: () => void; onWindowReady?: (win: ChildWindow) => () => void;
    openWindow?: (features: string) => ChildWindow | null; onBlocked?: () => void; visible?: boolean;
    children?: ReactNode | ((win: ChildWindow | null) => ReactNode);
};

export function PopoutWindow({ id, title, bounds, minSize, background, onClose, onWindowReady, openWindow, onBlocked, visible, children }: Props) {
    const [container, setContainer] = useState<HTMLDivElement | null>(null);
    const winRef = useRef<ChildWindow | null>(null);
    const held = useAppHeld();
    const { view, shortcuts } = usePopoutInput(container);

    useEffect(() => {
        const { width, height, left, top } = openingBounds(bounds);
        const features = `width=${width},height=${height},left=${left},top=${top}`;

        const win: ChildWindow | null = openWindow ? openWindow(features) : window.open('', `tfstudio-float-${id}`, features);
        if (!win) { (onBlocked ?? onClose)?.(); return; }
        winRef.current = win;

        const doc = win.document;
        startStandardsDocument(doc);
        doc.title = title;
        copyStyles(document, doc);
        mirrorRootStyle(document, doc);
        // Switching theme rewrites the palette on the main root, so follow it:
        // an open window changes with the rest of the app, not at its next open.
        const palette = new MutationObserver(() => mirrorRootStyle(document, doc));
        palette.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
        doc.body.style.margin = '0';
        doc.body.style.overflow = 'hidden';
        doc.body.style.background = background || '#1e1e1e';

        mountPortal(win, visible !== undefined, node => {
            if (winRef.current === win) setContainer(node);
        });
        const forgetWindow = onWindowReady?.(win);

        const close = linkWindowLifetime(win, onClose);
        return () => {
            palette.disconnect();
            forgetWindow?.();
            close();
            winRef.current = null;
        };
        // Opening is a one-shot: a later title or bounds change must not reopen
        // the window. The title is kept in step by the effect below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    useEffect(() => {
        if (winRef.current) winRef.current.document.title = title;
    }, [title]);

    useEffect(() => {
        if (winRef.current) winRef.current.document.body.style.background = background || '#1e1e1e';
    }, [background]);

    React.useLayoutEffect(() => revealWindow(container, visible, bounds, minSize), [container, visible]);

    if (!container || !view) return null;
    // `children` may be a function so the frame can reach the window it is
    // drawing the title bar for: only that window's bridge controls it.
    const content = typeof children === 'function' ? children(winRef.current) : children;
    // The tool keeps its place in the tree whether the cover is on or not, so
    // the hold does not mount it again.
    return ReactDOM.createPortal(h(WindowShortcutHost.Provider, { value: shortcuts && { ...shortcuts, view } },
        content, held && h(HeldCover, { win: winRef.current })), container);
}
