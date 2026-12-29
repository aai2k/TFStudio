import type { Context, ReactNode } from 'react';
import type { NativeWindowState } from '../../backend/floatWindows.js';

declare const React: typeof import('react');
let visibility: Context<boolean> | undefined;

type NativeHost = Window & { electronAPI?: { onWindowState?: typeof import('../../backend/floatWindows.js').onMainWindowState } };

// Keep native coordinates out of React state. Moving a tool need not redraw its plot.
const origins = new WeakMap<Window, { x: number; y: number }>();
export function windowOrigin(win: Window) {
    return origins.get(win) ?? { x: win.screenX || 0, y: win.screenY || 0 };
}

// WebView2 can keep document.visibilityState at "visible" while minimized.
// Losing focus alone still leaves a tool visible beside the other windows.
export function useNativeWindowState(win: Window | null) {
    const [state, report] = React.useState<NativeWindowState>({ maximized: false, minimized: false });
    React.useEffect(() => (win as NativeHost | null)?.electronAPI?.onWindowState?.(next => {
        report(previous => previous.maximized === next.maximized && previous.minimized === next.minimized ? previous : next);
    }, origin => { if (win) origins.set(win, origin); }), [win]);
    return state;
}

function windowVisibility() {
    return visibility ??= React.createContext(true);
}

export function WindowVisibilityProvider({ visible, children }: { visible: boolean; children?: ReactNode }) {
    return React.createElement(windowVisibility().Provider, { value: visible }, children);
}

/** A tool must be selected in its group and its native window must be visible. */
export function useWindowVisible(selected = true) {
    return React.useContext(windowVisibility()) && selected;
}
