import { useLayoutEffect } from 'react';

// Lock exports and start sampling in the same frame that exposes Stop.
// Each mounted optimizer owns one entry in the shared activity count.
export function useOptimizationActivity(running: boolean, begin: () => void, end: () => void) {
    useLayoutEffect(() => {
        if (!running) return;
        begin();
        return end;
    }, [running, begin, end]);
}
