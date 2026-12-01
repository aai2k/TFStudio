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
