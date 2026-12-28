import { useWindowVisible } from '../windowVisibility.js';

declare const React: typeof import('react');

/** Hold a memoized request while hidden so its running effect can finish. */
export function useVisibleRequest<T>(latest: T): T | null {
    const visible = useWindowVisible();
    const [accepted, setAccepted] = React.useState<T | null>(() => visible ? latest : null);
    if (visible && !Object.is(accepted, latest)) {
        setAccepted(() => latest);
        return latest;
    }
    return accepted;
}

/** Keep the accepted request and its metadata together. A deferred change
 * must not be mistaken for a completed calculation with no results. */
export function usePreparedRequest<T>(calculate: () => T, dependencies: import('react').DependencyList) {
    const latest = React.useCallback(calculate, dependencies);
    const accepted = useVisibleRequest(latest);
    const value = React.useMemo(() => accepted ? accepted() : null, [accepted]);
    return { value, deferred: accepted !== latest };
}

/** Local results belong only to the inputs that produced them. */
export function useVisibleMemo<T>(calculate: () => T, dependencies: import('react').DependencyList): T | null {
    const { value, deferred } = usePreparedRequest(calculate, dependencies);
    return deferred ? null : value;
}

/** Hiding a tab cancels its delay, leaving already submitted work alone. */
export function useDelayedRequest<T>(request: T | null, delayMs: number, submit: (value: T) => void) {
    const visible = useWindowVisible();
    React.useEffect(() => {
        if (!visible || request === null) return;
        const timer = setTimeout(() => submit(request), delayMs);
        return () => clearTimeout(timer);
    }, [visible, request, delayMs, submit]);
}
