import type { Context, ReactNode } from 'react';

declare const React: typeof import('react');
let visibility: Context<boolean> | undefined;

function windowVisibility() {
    return visibility ??= React.createContext(true);
}

export function WindowVisibilityProvider({ visible, children }: { visible: boolean; children?: ReactNode }) {
    return React.createElement(windowVisibility().Provider, { value: visible }, children);
}

/** Whether the window is selected in its group or floating on its own. */
export function useWindowVisible() {
    return React.useContext(windowVisibility());
}
