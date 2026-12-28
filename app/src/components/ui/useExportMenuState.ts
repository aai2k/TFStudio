import { useContext, useLayoutEffect, useState } from 'react';
import { DesignContext } from '../../state/DesignContext.js';

export function useExportMenuState(ready: boolean) {
    // Preview results can become ready many times before the run ends.
    const optimizing = useContext(DesignContext)?.isOptimizing;
    const enabled = ready && !optimizing;
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        if (!enabled) setOpen(false);
    }, [enabled]);
    return { enabled, optimizing, open: enabled && open, setOpen };
}
