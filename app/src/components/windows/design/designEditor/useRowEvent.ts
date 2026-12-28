import { useCallback, useLayoutEffect, useRef } from 'react';

// Each row receives the same handler. A selection change must reach the next
// click or drag without making every row render to receive a new callback.
export function useRowEvent<Args extends unknown[]>(handle: (...args: Args) => void) {
    const current = useRef(handle);
    useLayoutEffect(() => { current.current = handle; });
    return useCallback((...args: Args) => current.current(...args), []);
}
