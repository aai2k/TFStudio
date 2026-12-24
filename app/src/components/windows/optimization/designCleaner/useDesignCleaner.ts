import { useDesign } from '../../../../state/DesignContext.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { listThinLayers } from '../../../../utils/synthesis/designCleaner.js';
import { applyCleanup, computeCleanupPreview, offersSide } from './model.js';
import { designCleanerSession } from './sessionState.js';
import { useWindowSession } from '../../windowSession.js';
import { useMeritValues, MERIT_ONLY, meritOrInfinity } from '../useMeritValues.js';
import type { CleanerDesign, CleanupPreview } from '../../../../utils/synthesis/designCleaner.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Design = CleanerDesign & { id?: string | number | null; meritOperands?: SavedMeritOperand[] };
type Side = 'front' | 'back' | 'both';
type Settings = Parameters<typeof applyCleanup>[3];
type Progress = Parameters<NonNullable<Settings['onProgress']>>[0];
type RunProps = { dc: (typeof en)['designCleaner']; design: Design; preview: CleanupPreview | null; settings: Settings; resolveMaterial: unknown; updateDesign: ReturnType<typeof useDesign>['updateDesign']; checkpoint: () => void };

const { useState, useMemo, useCallback, useEffect, useRef } = React;
const NO_OPERANDS: SavedMeritOperand[] = [];

/**
 * The MF of the design and of its cleaned preview, as the Merit Function
 * Editor shows each (useMeritValues), with `beforeProvisional` and
 * `afterProvisional` marking a value read at the default steps. Only show
 * current readings, since the two requests can finish in either order.
 */
export function useCleanerMerit(design: Design, cleaned: Design | null, hold: boolean) {
    const operands = design?.meritOperands || NO_OPERANDS;
    const before = useMeritValues(design, operands, hold, MERIT_ONLY);
    const after = useMeritValues(cleaned, operands, hold, MERIT_ONLY);
    return {
        hasMerit: operands.length > 0,
        mfBefore: before.busy || before.awaitingFirst ? null : meritOrInfinity(before, 'mf'),
        mfAfter: after.busy || after.awaitingFirst ? null : meritOrInfinity(after, 'mf'),
        beforeProvisional: before.mfProvisional, afterProvisional: after.mfProvisional,
    };
}

// Apply + the optional re-optimize pass, run in the optimizer worker so the
// window stays responsive. `progress` is { step, iters, mf } while the pass
// runs. Stop ends the pass and applies the cleanup with the best thicknesses
// so far. Closing the window or switching to another design discards the
// pass: its result belongs to the design it started on, and the update would
// land on whichever design is active by then. The result is written with the
// latest updateDesign: the one from the click applies its patch to the design
// as it was then, and would put back anything edited while the pass ran.
export function useCleanupRun({ dc, design, preview, settings, resolveMaterial, updateDesign, checkpoint }: RunProps) {
    const [applying,  setApplying]  = useState(false);
    const [progress,  setProgress]  = useState<Progress | null>(null);
    const [resultMsg, setResultMsg] = useState<string | null>(null);
    const runRef = useRef<{ designId: Design['id']; ctrl: AbortController; closed: boolean } | null>(null);
    const designIdRef = useRef(design?.id);
    designIdRef.current = design?.id;
    const updateDesignRef = useRef(updateDesign);
    updateDesignRef.current = updateDesign;

    useEffect(() => () => {
        const run = runRef.current;
        if (run) { run.closed = true; run.ctrl.abort(); }
    }, []);
    useEffect(() => {
        if (runRef.current && runRef.current.designId !== design?.id) runRef.current.ctrl.abort();
    }, [design?.id]);

    const apply = useCallback(async () => {
        if (runRef.current) return;
        if (!preview || preview.ops.length === 0) {
            setResultMsg(dc.nothingToDo);
            return;
        }
        const run = { designId: design.id, ctrl: new AbortController(), closed: false };
        const sameDesign = () => designIdRef.current === run.designId;
        runRef.current = run;
        setApplying(true);
        setResultMsg(null);

        try {
            const { nextDesign, msg } = await applyCleanup(preview, design, dc, {
                ...settings, signal: run.ctrl.signal, onProgress: setProgress,
            }, resolveMaterial);
            if (run.closed) return;
            if (sameDesign()) {
                // Single undo checkpoint covers both the cleanup and any refinement
                if (typeof checkpoint === 'function') checkpoint();
                updateDesignRef.current({ frontLayers: nextDesign.frontLayers, backLayers: nextDesign.backLayers });
                setResultMsg(msg);
            } else {
                setResultMsg(dc.discarded);
            }
        } catch (e) {
            setResultMsg(dc.failed((e as Error).message || String(e)));
        }
        runRef.current = null;
        setProgress(null);
        setApplying(false);
    }, [preview, dc, design, checkpoint, settings, resolveMaterial]);

    const stop = useCallback(() => runRef.current?.ctrl.abort(), []);

    return { applying, progress, resultMsg, apply, stop };
}

export function useDesignCleaner(dc: (typeof en)['designCleaner']) {
    const { design: savedDesign, updateDesign, checkpoint, isOptimizing } = useDesign();
    const design = savedDesign as Design;

    const [session, setField] = useWindowSession(designCleanerSession, design);
    const { side, dMin, mergeAdjacent, reoptimize, reoptIters, reoptMethod } = session;
    const setSide          = (value: string) => setField('side', value);
    const setDMin          = (value: number | null) => setField('dMin', value as number);
    const setMergeAdjacent = (value: boolean) => setField('mergeAdjacent', value);
    const setReoptimize    = (value: boolean) => setField('reoptimize', value);
    const setReoptIters    = (value: number | null) => setField('reoptIters', value as number);
    const setReoptMethod   = (value: string) => setField('reoptMethod', value);

    // The side picked counts only where the window offers the choice, so a
    // Back picked on one design never leaves another with nothing to clean.
    const sideOffered = offersSide(design);
    const cleaned = (sideOffered ? side : 'both') as Side;

    const resolveMaterial = useMemo(() => designMaterialLookup(design), [design]);

    const preview = useMemo(
        () => computeCleanupPreview(design, { dMin, mergeAdjacent, side: cleaned }),
        [design, dMin, mergeAdjacent, cleaned]
    );

    const merit = useCleanerMerit(design, preview?.design ?? null, isOptimizing);

    const settings = useMemo(() => ({ reoptimize, reoptIters, reoptMethod, dMin, side: cleaned }), [reoptimize, reoptIters, reoptMethod, dMin, cleaned]);
    const run = useCleanupRun({ dc, design, preview, settings, resolveMaterial, updateDesign, checkpoint });

    const ops = preview?.ops || [];
    const removedOps = ops.filter(o => o.kind === 'remove');
    const mergedOps  = ops.filter(o => o.kind === 'merge');

    // Thin-layer-only list (for the "what's currently sub-threshold" view —
    // the Thin Layer Removal mode)
    const thinList = listThinLayers(design, dMin, cleaned);

    return {
        design, sideOffered, side, setSide, dMin, setDMin, mergeAdjacent, setMergeAdjacent,
        reoptimize, setReoptimize,
        reoptIters, setReoptIters, reoptMethod, setReoptMethod, ...run,
        preview, ...merit,
        ops, removedOps, mergedOps, thinList,
    };
}
