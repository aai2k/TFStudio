import {
    makeDefaultSurfaceSpec, isLayerVar, defaultAxisRange, quantitySides, sweptLayers,
} from '../../../../utils/physics/plotQuantities.js';
import { BASE_ENVIRONMENT } from '../../../../utils/environments/environments.js';
import { surfaceEnvironment, withEnvironment } from './environmentField.js';
import { createSurfaceJob, surfaceJobFor } from './surfaceJob.js';
import { plotEngineSession } from './sessionState.js';
import { useWindowCopy, useWindowSession } from '../../windowSession.js';
import { useAfterRefreshAll } from '../../../../state/refreshAll.js';
import type { SetStateAction } from 'react';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { SurfaceSpec, SurfaceResult } from './surfaceRunner.js';
declare const React: typeof import('react');

const { useState, useEffect, useMemo, useCallback, useSyncExternalStore } = React;

// Reads the surface state from the session store, building a default
// specification while the design has none of its own yet.
function useStoredSurfaceState(design: SavedDesign, evalMode: string) {
    const [session, setField] = useWindowSession(plotEngineSession, design);
    // Memoised so the substituted default is one stable object rather than a new
    // one per render, which would re-run the sweep effects on every render.
    const surfaceSpec = useMemo<SurfaceSpec>(
        () => session.surfaceSpec || makeDefaultSurfaceSpec(design, { surfaceMode: evalMode || 'front' }),
        [session.surfaceSpec, design, evalMode],
    );
    const setSurfaceSpec = useCallback((next: SetStateAction<SurfaceSpec>) => {
        setField('surfaceSpec', current => {
            const base = current || makeDefaultSurfaceSpec(design, { surfaceMode: evalMode || 'front' });
            return typeof next === 'function' ? next(base) : next;
        });
    }, [setField, design, evalMode]);
    const setSurfaceResult = useCallback((value: SurfaceResult | null) => {
        setField('surfaceResult', value);
    }, [setField]);
    return {
        plotMode: session.plotMode,
        setPlotMode: (value: string) => setField('plotMode', value),
        surfaceSpec,
        setSurfaceSpec,
        surfaceResult: session.surfaceResult,
        setSurfaceResult,
        showTable: session.showTable,
        setShowTable: (value: SetStateAction<boolean>) => setField('showTable', value),
    };
}

// A quantity read on fewer sides than the one set is read on its first, as a
// curve's axis is (curveEdits.js).
function onItsSide(spec: SurfaceSpec): SurfaceSpec {
    const sides = quantitySides(spec.z);
    return sides.length && !sides.includes(spec.surfaceMode) ? { ...spec, surfaceMode: sides[0]! } : spec;
}

export function patchSurfaceSpec(previous: SurfaceSpec, patch: Partial<SurfaceSpec>, design: SavedDesign) {
    const next = onItsSide({ ...previous, ...patch });
    if (patch.z !== 'MF') return next;
    const nLayers = sweptLayers(design).length;
    if (!isLayerVar(next.xVar)) {
        next.xVar = 'thk:0';
        const range = defaultAxisRange(design, next.xVar);
        next.xFrom = range.from;
        next.xTo = range.to;
    }
    // A design with one layer on the swept side has no second thickness for Y; its MF
    // surface is refused for its axes (surfaceRunner.js).
    if (!isLayerVar(next.yVar) && nLayers > 1) {
        next.yVar = 'thk:1';
        const range = defaultAxisRange(design, next.yVar);
        next.yFrom = range.from;
        next.yTo = range.to;
    }
    return next;
}

function useSurfaceCompute(design: SavedDesign, surfaceSpec: SurfaceSpec, surfaceResult: SurfaceResult | null) {
    const copyId = useWindowCopy();
    const [standalone] = useState(() => copyId == null ? createSurfaceJob() : null);
    const job = standalone ?? surfaceJobFor(copyId);
    const { computing, progress } = useSyncExternalStore(job.subscribe, job.getSnapshot);
    const inputs = useMemo(() => ({ design, specKey: JSON.stringify(surfaceSpec) }), [design, surfaceSpec]);
    useEffect(() => job.invalidate(inputs), [job, inputs]);
    useEffect(() => standalone?.stop, [standalone]);

    const startSweep = () => job.start(inputs, surfaceSpec, result => {
        plotEngineSession.write(design, { surfaceResult: withEnvironment(result, surfaceSpec.env ?? undefined) }, copyId);
    });
    const computeSurfaceNow = () => {
        if (!job.getSnapshot().computing) startSweep();
    };

    // After Refresh all a surface on screen, or one being computed, is computed
    // again against the files just read. The design changed in the same render,
    // so the effect above has already ended a sweep in flight; `computing`
    // still holds its value from before, which is why the guard is bypassed.
    useAfterRefreshAll(() => {
        if (!surfaceResult && !computing) return;
        startSweep();
    });

    return { computing, progress, computeSurfaceNow, stop: job.stop };
}

/**
 * The heatmap and 3D surface, its specification kept in the window's session.
 * `currentId` is the design's current environment, which a surface on Current
 * is computed in; `computedSpec` is the specification as it is computed
 * (environmentField.js surfaceEnvironment). A surface is kept with the
 * environment it was computed in, and `surfaceResult` gives it only while the
 * settings compute in that environment, so moving the current environment or
 * deleting the one chosen leaves the plot empty until Compute, and going back
 * shows it again. A surface computed before the design had environments is
 * environment 1's.
 */
export function useSurfacePlot(design: SavedDesign, evalMode: string, currentId = BASE_ENVIRONMENT) {
    const state = useStoredSurfaceState(design, evalMode);
    const env = surfaceEnvironment(state.surfaceSpec, design, currentId);
    const computedSpec = useMemo(() => withEnvironment(state.surfaceSpec, env), [state.surfaceSpec, env]);
    const kept = state.surfaceResult;
    const surfaceResult = kept && (kept.env ?? BASE_ENVIRONMENT) !== (env ?? BASE_ENVIRONMENT) ? null : kept;
    const compute = useSurfaceCompute(design, computedSpec, surfaceResult);
    const { stop } = compute;
    const { setSurfaceSpec, setSurfaceResult } = state;
    const updateSurface = useCallback((patch: Partial<SurfaceSpec>) => {
        stop();
        setSurfaceSpec(previous => patchSurfaceSpec(previous, patch, design));
        setSurfaceResult(null);
    }, [design, stop, setSurfaceSpec, setSurfaceResult]);
    return { ...state, surfaceResult, ...compute, updateSurface, computedSpec };
}
