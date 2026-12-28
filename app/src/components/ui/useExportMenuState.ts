import { useContext, useLayoutEffect, useState } from 'react';
import { DesignContext } from '../../state/DesignContext.js';

export function useExportAvailability(ready: boolean, pending = false) {
    // Preview results can become ready many times before the run ends.
    const optimizing = useContext(DesignContext)?.isOptimizing;
    return { enabled: ready && !pending && !optimizing, optimizing };
}

export function useExportMenuState(ready: boolean, pending = false) {
    const { enabled, optimizing } = useExportAvailability(ready, pending);
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        if (!enabled) setOpen(false);
    }, [enabled]);
    return { enabled, optimizing, open: enabled && open, setOpen };
}
