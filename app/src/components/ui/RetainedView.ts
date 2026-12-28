import type { ReactNode } from 'react';

declare const React: typeof import('react');
export const RetainedViewContext = React.createContext(false);

// Keep the last complete view, including its labels, in the same DOM nodes.
// The new controls and export handlers live outside this read-only preview.
export function RetainedView({ pending = false, children }: { pending?: boolean; children?: ReactNode }) {
    const last = React.useRef<ReactNode>(null);
    React.useLayoutEffect(() => {
        if (!pending) last.current = children;
    }, [pending, children]);
    const holding = pending && last.current != null;
    return React.createElement('div', { inert: holding, style: { display: 'contents' } },
        React.createElement(RetainedViewContext.Provider, { value: holding }, holding ? last.current : children));
}
