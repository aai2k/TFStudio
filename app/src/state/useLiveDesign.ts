import type { Dispatch, SetStateAction } from 'react';
import type { SavedDesign, SavedMaterial } from '../utils/io/newDesign.js';
import { useDesign } from './DesignContext.js';
import { CATALOGS_CHANGED } from '../utils/materials/catalogManager.js';
import { keepRemovedMaterials } from '../utils/materials/keepRemovedMaterials.js';
import { useCatalogFollowing } from '../utils/materials/useCatalogRevision.js';
import { useWindowVisible } from '../components/windows/windowVisibility.js';

declare const React: typeof import('react');
const { useEffect, useMemo, useRef, useState } = React;

// Redraw interval for live previews while an optimizer run is in progress.
// Optical Evaluation has used this cadence since live preview was introduced;
// every window that follows a run shares it so they redraw together.
export const OPTIMIZATION_PREVIEW_MS = 250;

type Sample = { design: SavedDesign; key: object; sampling: boolean; catalogRevision: number };

function useHeldMaterials(isOptimizing: boolean, setSampled: Dispatch<SetStateAction<Sample | null>>) {
    // Synthesis can replace a layer while a window still shows it. The
    // store preserves deleted materials only for the latest stack.
    useEffect(() => {
        if (!isOptimizing) return;
        const keepCopies = (event: Event) => {
            const removed = (event as CustomEvent<{ removed?: Record<string, SavedMaterial> }>).detail?.removed;
            if (!removed) return;
            setSampled(previous => {
                if (!previous) return previous;
                const { designs, changed } = keepRemovedMaterials({ held: previous.design }, removed);
                return changed.length ? { ...previous, design: designs.held! } : previous;
            });
        };
        window.addEventListener(CATALOGS_CHANGED, keepCopies);
        return () => window.removeEventListener(CATALOGS_CHANGED, keepCopies);
    }, [isOptimizing, setSampled]);
}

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
export function useLiveDesign(intervalMs = OPTIMIZATION_PREVIEW_MS): {
    design: SavedDesign; preview: boolean; previewKey?: object;
} {
    const { design, isOptimizing, liveUpdate, getDesignRevision, catalogRevision } = useDesign();
    const visible = useWindowVisible();
    const preview = isOptimizing && liveUpdate;
    const sampling = preview && visible;
    // User edits advance the revision. Transient optimizer updates leave it alone.
    const revision = getDesignRevision?.();
    const key = useMemo(() => ({ id: design.id, revision }), [design.id, revision]);
    // Only successive optimizer samples can share work across frames.
    const previewKey = useMemo(() => preview ? { key, catalogRevision } : undefined, [preview, key, catalogRevision]);
    const frame = useMemo(() => ({ design, key, sampling, catalogRevision }), [design, key, sampling, catalogRevision]);
    const latest = useRef(frame);
    latest.current = frame;
    const [sampled, setSampled] = useState<Sample | null>(null);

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

    useHeldMaterials(isOptimizing, setSampled);

    // Never present a frame from another design or a previous manual edit,
    // even on the first render before the effect takes its initial sample.
    const current = sampled?.key === key && (!sampling || sampled.sampling);
    const shown = isOptimizing && current ? sampled : frame;
    // A material edit changes n,k even when Auto-update holds the stack.
    const changed = shown.catalogRevision !== catalogRevision;
    const updated = useCatalogFollowing(shown.design, changed ? catalogRevision : 0);
    return { design: updated, preview, previewKey };
}
