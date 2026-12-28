import { useDesign } from './DesignContext.js';
import { useWindowVisible } from '../components/windows/windowVisibility.js';

declare const React: typeof import('react');
const { useEffect, useMemo, useRef, useState } = React;

// Redraw interval for live previews while an optimizer run is in progress.
// Optical Evaluation has used this cadence since live preview was introduced;
// every window that follows a run shares it so they redraw together.
export const OPTIMIZATION_PREVIEW_MS = 250;

/**
 * The active design, sampled at a fixed rate while an optimizer run is driving
 * it.
 *
 * A run replaces the design far faster than any analysis window can redraw. A
 * window that recomputes on every update saturates the main thread and the
 * whole interface stops responding, so live-preview consumers follow this
 * value instead of the design itself.
 *
 * `preview` is true while the design is being sampled. An expensive window can
 * use it to compute something cheaper than its final result, since a curve
 * being watched while it moves does not need the resolution of one being read.
 *
 * With the live-update setting off, a run is not followed at all: the design
 * holds where it was when the run started, and the window updates once when it
 * stops. Nothing here affects ordinary edits, which always show immediately.
 */
export function useLiveDesign(intervalMs = OPTIMIZATION_PREVIEW_MS) {
    const { design, isOptimizing, liveUpdate, getDesignRevision } = useDesign();
    const visible = useWindowVisible();
    const preview = isOptimizing && liveUpdate;
    const sampling = preview && visible;
    // User edits advance the revision. Transient optimizer updates leave it alone.
    const revision = getDesignRevision?.();
    const key = useMemo(() => ({ id: design.id, revision }), [design.id, revision]);
    const frame = useMemo(() => ({ design, key, sampling }), [design, key, sampling]);
    const latest = useRef(frame);
    latest.current = frame;
    const [sampled, setSampled] = useState<typeof frame | null>(null);

    useEffect(() => {
        if (!isOptimizing) {
            setSampled(null);
            return undefined;
        }
        // A hidden window needs no timer. On return it should evaluate the
        // latest frame only when Auto-update is on.
        const next = latest.current;
        setSampled(previous => preview && !sampling && previous?.key === key
            ? { ...previous, sampling: false } : next);
        if (!sampling) return undefined;
        const timer = setInterval(() => setSampled(latest.current), intervalMs);
        return () => clearInterval(timer);
    }, [isOptimizing, preview, sampling, intervalMs, key]);

    // Never present a frame from another design or a previous manual edit,
    // even on the first render before the effect takes its initial sample.
    const current = sampled?.key === key && (!sampling || sampled.sampling);
    return { design: isOptimizing && current ? sampled.design : design, preview };
}
