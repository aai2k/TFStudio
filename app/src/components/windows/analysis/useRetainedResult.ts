declare const React: typeof import('react');

/** Keep a completed plot and its metadata together while the same view recalculates. */
export function useRetainedResult<K, T>(viewKey: K, value: T, pending: boolean): T {
    const last = React.useRef<{ viewKey: K; value: T } | null>(null);
    React.useLayoutEffect(() => {
        if (!pending) last.current = { viewKey, value };
    }, [viewKey, value, pending]);
    const previous = last.current;
    return pending && previous && previous.viewKey === viewKey ? previous.value : value;
}
