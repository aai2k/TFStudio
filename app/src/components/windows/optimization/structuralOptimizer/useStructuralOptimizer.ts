import type { SavedDesign, SavedLayer, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { Ctx, Row, Trend, Baseline, Block, Config } from './windowRun.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import { useOptimizationActivity } from '../useOptimizationActivity.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Ref<T> = { current: T };
type Props = Pick<ReturnType<typeof useDesign>, 'design' | 'updateDesign' | 'checkpoint' | 'beginOptimization' | 'endOptimization' | 'getDesignRevision'> & { t: typeof en };
type Cache = { generations: Row[]; runs?: Block[]; savedDesign: Baseline | null; baseDesign: SavedDesign | null; baseRev?: number; trend?: Trend[] };
type CacheRefs = Pick<Ctx, 'designRef' | 'gensRef' | 'savedDesignRef' | 'baseDesignRef' | 'trendRef' | 'runsRef'> & { baseRevRef: Ref<number> };
type SwitchCtx = Omit<CacheRefs, "designRef"> & Pick<Ctx, 'genCountRef' | 'runOpenRef' | 'setGenerations' | 'setTopDesigns' | 'setTrend' | 'setMfBest' | 'setMf' | 'setOmf' | 'setOmfBest' | 'setLayerCount' | 'setCanReset' | 'setIter' | 'setStatusMsg'> & { design: SavedDesign; lastDesignId: Ref<string | null>; cancelRun: () => void; getDesignRevision: Props['getDesignRevision'] };
type Update = Props['updateDesign'];
import {
    sideKeyFor, useCatSelection, minOmfOf, computePareto,
} from '../synthesisShared/synthesisHelpers.js';
import { usePersistentNumber } from '../../../ui/usePersistentState.js';
import { activeBaseline, undoRunBlock } from '../synthesisShared/runBlocks.js';
import { getCached, setCached, clearCached } from './sessionState.js';
import { teardownRun } from '../synthesisShared/teardownRun.js';
import { useStopOnEdit } from '../synthesisShared/startRun.js';
import { showAcceptedDesign } from '../synthesisShared/showAcceptedDesign.js';
import { STRUCTURAL_DEFAULTS } from '../../../../utils/structural/settings.js';
import { STRUCT_CATS_KEY, loadKinds, saveKinds } from './structuralSettings.js';
import { startWindowRun } from './windowRun.js';
import { useMinThickness } from './useMinThickness.js';

const { useCallback, useEffect, useRef, useState } = React;

// The run cache carries the edit revision its base design belongs to, which
// loadDesignSwitch restores.
function persistCache(refs: CacheRefs) {
    setCached(refs.designRef.current?.id, {
        generations: refs.gensRef.current,
        runs: refs.runsRef.current,
        savedDesign: refs.savedDesignRef.current,
        baseDesign: refs.baseDesignRef.current,
        baseRev: refs.baseRevRef.current,
        trend: refs.trendRef.current,
    });
}

function applySnapshotToDesign(generation: Row, refs: Pick<CacheRefs, "designRef" | "baseDesignRef">, updateDesign: Update) {
    const patch: { frontLayers?: SavedLayer[]; backLayers?: SavedLayer[] } = {};
    if (generation.frontSnap || generation.backSnap) {
        if (generation.frontSnap) patch.frontLayers = JSON.parse(JSON.stringify(generation.frontSnap));
        if (generation.backSnap) patch.backLayers = JSON.parse(JSON.stringify(generation.backSnap));
    } else {
        const layerKey = generation.side === 'back' ? 'backLayers' : sideKeyFor(refs.designRef.current as Parameters<typeof sideKeyFor>[0]);
        patch[layerKey] = JSON.parse(JSON.stringify(generation.layers || []));
    }
    updateDesign(patch);
    refs.baseDesignRef.current = { ...(refs.baseDesignRef.current || refs.designRef.current), ...patch };
}

function applyCachedRun(ctx: SwitchCtx, cached: Cache) {
    const { gensRef, genCountRef, savedDesignRef, baseDesignRef, trendRef, runsRef, runOpenRef, design } = ctx;
    gensRef.current = cached.generations;
    runsRef.current = cached.runs || [];
    // A remount is not a Stop: the run that filled this cache is over, so its
    // block is closed and the next Run press opens a new one.
    runOpenRef.current = false;
    genCountRef.current = cached.generations.length
        ? cached.generations[cached.generations.length - 1]!.genNum
        : 0;
    savedDesignRef.current = cached.savedDesign;
    baseDesignRef.current = cached.baseDesign;
    trendRef.current = cached.trend || [];
    const bestMFv = cached.generations.length
        ? Math.min(...cached.generations.map(generation => generation.mf))
        : null;
    ctx.setGenerations(cached.generations.slice());
    ctx.setTopDesigns(computePareto(cached.generations));
    ctx.setTrend(trendRef.current.slice());
    ctx.setMfBest(bestMFv);
    ctx.setMf(cached.generations.length ? cached.generations[cached.generations.length - 1]!.mf : null);
    ctx.setOmf(cached.generations.length ? (cached.generations[cached.generations.length - 1]!.omf ?? null) : null);
    ctx.setOmfBest(minOmfOf(cached.generations));
    ctx.setLayerCount(cached.generations.length
        ? cached.generations[cached.generations.length - 1]!.layerCount
        : (design?.[sideKeyFor(design as Parameters<typeof sideKeyFor>[0])] || []).length);
    ctx.setCanReset(!!cached.savedDesign);
    // The cache keeps no iteration count, and the one on screen belongs to the
    // design switched away from.
    ctx.setIter(0);
}

function applyFreshRun(ctx: SwitchCtx) {
    const { gensRef, genCountRef, savedDesignRef, baseDesignRef, trendRef, runsRef, runOpenRef, design } = ctx;
    gensRef.current = [];
    runsRef.current = [];
    runOpenRef.current = false;
    genCountRef.current = 0;
    trendRef.current = [];
    savedDesignRef.current = null;
    baseDesignRef.current = null;
    ctx.setGenerations([]);
    ctx.setTopDesigns([]);
    ctx.setTrend([]);
    ctx.setMf(null);
    ctx.setMfBest(null);
    ctx.setOmf(null);
    ctx.setOmfBest(null);
    ctx.setIter(0);
    ctx.setLayerCount((design?.[sideKeyFor(design as Parameters<typeof sideKeyFor>[0])] || []).length);
    ctx.setCanReset(false);
}

/** Stop on a design switch and show the new design's cached run, or none. */
export function loadDesignSwitch(ctx: SwitchCtx) {
    const { design, lastDesignId, cancelRun, baseRevRef, getDesignRevision } = ctx;
    const prevId = lastDesignId.current;
    const newId = design?.id ?? null;
    lastDesignId.current = newId;
    // The updater already targets the new design. Only an explicit Stop may
    // restore the last accepted layers.
    if (prevId && prevId !== newId) cancelRun();
    const cached = getCached(newId) as Cache | null;
    if (cached) applyCachedRun(ctx, cached);
    else applyFreshRun(ctx);
    // An edit made while the window was closed reads as an edit on the next
    // Run; a cache without a revision matches nothing.
    baseRevRef.current = cached ? (cached.baseRev ?? -1) : (getDesignRevision?.(newId) ?? 0);
    ctx.setStatusMsg('');
}

// After a Stop of a run, the design the next Run goes on from, unless the
// design was edited while the run was going.
function showAcceptedAfterStop(wasRunning: boolean, { designRef, baseRevRef, getDesignRevision, ...shown }: Parameters<typeof showAcceptedDesign>[0] & { designRef: Ref<SavedDesign>; baseRevRef: Ref<number>; getDesignRevision: Props["getDesignRevision"] }) {
    if (!wasRunning || getDesignRevision?.(designRef.current?.id) !== baseRevRef.current) return;
    // Structural varies only the active side, even on an independent pair.
    showAcceptedDesign(shown, base => base[sideKeyFor(base)]?.length ?? 0);
}

// Drop a cached optimizer base after a real editor write. Optimizer previews are
// transient and do not bump the design revision, so Stop -> Run still resumes
// the open block when the user has not edited the stack.
export function reconcileStructuralBaseWithEdits(refs: Pick<CacheRefs, "designRef" | "baseDesignRef" | "baseRevRef"> & Pick<Ctx, "runOpenRef">, getDesignRevision: Props["getDesignRevision"]) {
    const rev = getDesignRevision?.(refs.designRef.current?.id) ?? 0;
    if (rev === refs.baseRevRef.current) return false;
    refs.baseDesignRef.current = null;
    refs.runOpenRef.current = false;
    refs.baseRevRef.current = rev;
    return true;
}

export function useStructuralOptimizer({
    design, updateDesign, checkpoint, beginOptimization, endOptimization, getDesignRevision, t,
}: Props) {
    const ts = t.structural;

    const D = STRUCTURAL_DEFAULTS;
    const [maxIter,    setMaxIter]    = usePersistentNumber('tfstudio_struct_maxIter', D.maxIter);
    const [targetMF,   setTargetMF]   = usePersistentNumber('tfstudio_struct_targetMF', D.targetMF);
    const [T0,         setT0]         = usePersistentNumber('tfstudio_struct_T0', D.T0);
    const [jitterPct,  setJitterPct]  = usePersistentNumber('tfstudio_struct_jitter', D.jitterPct);
    const [refineIter, setRefineIter] = usePersistentNumber('tfstudio_struct_refineIter', D.refineIter);
    const [addMaxNm,   setAddMax]     = usePersistentNumber('tfstudio_struct_addMax', D.addMaxNm);
    const [maxLayers,  setMaxLayers]  = usePersistentNumber('tfstudio_struct_maxLayers', D.maxLayers);
    const [deepMode,   setDeepMode]   = usePersistentNumber('tfstudio_struct_deepMode', 0);
    const [deepMaxMin, setDeepMaxMin] = usePersistentNumber('tfstudio_struct_deepMaxMin', 0);
    const [reheats,    setReheats]    = useState(0);
    // Seed of the run's random stream, null to draw a fresh one (runState.js).
    const [seed,       setSeed]       = useState<number | null>(null);
    const [kinds,      setKinds]      = useState(loadKinds);
    const {
        selectedCats, selectedCatsRef, handleToggleCat, handleSelectAllCats, handleClearCats,
        excludedMats, excludedMatsRef, handleToggleMat,
    } = useCatSelection(STRUCT_CATS_KEY, design);

    const [running,    setRunning]    = useState(false);
    const [iter,       setIter]       = useState(0);
    const [temp,       setTemp]       = useState<number | null>(null);
    const [accRate,    setAccRate]    = useState<number | null>(null);
    const [mf,         setMf]         = useState<number | null>(null);
    const [mfBest,     setMfBest]     = useState<number | null>(null);
    const [omf,        setOmf]        = useState<number | null>(null);
    const [omfBest,    setOmfBest]    = useState<number | null>(null);
    const [layerCount, setLayerCount] = useState(0);
    const [generations, setGenerations] = useState<Row[]>([]);
    const [topDesigns, setTopDesigns] = useState<Row[]>([]);
    const [trend,      setTrend]      = useState<Trend[]>([]);
    const [canReset,   setCanReset]   = useState(false);
    const [statusMsg,  setStatusMsg]  = useState('');

    const runningRef   = useRef(false);
    const { dMin, setDMin, maxMNT } = useMinThickness(design as Parameters<typeof useMinThickness>[0], runningRef);
    const activeRunRef = useRef<object | null>(null);
    const abortRef     = useRef<AbortController | null>(null);
    const designRef    = useRef(design);
    const operandsRef  = useRef<SavedMeritOperand[]>([]);
    const savedDesignRef = useRef<Baseline | null>(null);
    const baseDesignRef  = useRef<SavedDesign | null>(null);
    const baseRevRef     = useRef(0);
    const gensRef      = useRef<Row[]>([]);
    const runsRef      = useRef<Block[]>([]);     // run blocks — see synthesisShared/runBlocks.js
    const runOpenRef   = useRef(false);  // a block is open (Stop→Run continues it)
    const genCountRef  = useRef(0);
    const trendRef     = useRef<Trend[]>([]);
    const updateDesignRef = useRef(updateDesign);
    const checkpointRef   = useRef(checkpoint);

    const cfgRef = useRef<Config>({} as Config);
    useEffect(() => {
        cfgRef.current = {
            maxIter, targetMF, T0, jitterPct, refineIter, dMin, addMaxNm, maxLayers, kinds,
            deepMode: !!deepMode, deepMaxMin, seed,
        };
    }, [maxIter, targetMF, T0, jitterPct, refineIter, dMin, addMaxNm, maxLayers, kinds, deepMode, deepMaxMin, seed]);

    useEffect(() => { updateDesignRef.current = updateDesign; }, [updateDesign]);
    useEffect(() => { checkpointRef.current = checkpoint; }, [checkpoint]);
    useEffect(() => { designRef.current = design; }, [design]);
    const operands = design?.meritOperands || [];
    useEffect(() => { operandsRef.current = operands; }, [operands]);

    useOptimizationActivity(running, beginOptimization, endOptimization);

    useEffect(() => {
        if (!runningRef.current) {
            setLayerCount((design[sideKeyFor(design as Parameters<typeof sideKeyFor>[0])] || []).length);
        }
    }, [design]);

    const cancelRun = useCallback(() => {
        teardownRun({ runningRef, activeRunRef, abortRef });
        setRunning(false);
        setTemp(null);
    }, []);

    const lastDesignId = useRef<string | null>(null);
    useEffect(() => {
        loadDesignSwitch({
            design, lastDesignId, cancelRun,
            gensRef, genCountRef, savedDesignRef, baseDesignRef, baseRevRef, trendRef, runsRef, runOpenRef,
            getDesignRevision,
            setGenerations, setTopDesigns, setTrend, setMfBest, setMf, setOmf, setOmfBest,
            setLayerCount, setCanReset, setIter, setStatusMsg,
        });
    }, [design?.id]);

    useEffect(() => () => {
        teardownRun({ runningRef, activeRunRef, abortRef });
        saveCache();
    }, []);

    function saveCache() {
        persistCache({ designRef, gensRef, savedDesignRef, baseDesignRef, baseRevRef, trendRef, runsRef });
    }

    const stopOpt = useCallback((message?: string) => {
        const wasRunning = runningRef.current;
        cancelRun();
        showAcceptedAfterStop(wasRunning, {
            designRef, baseRevRef, getDesignRevision,
            baseDesignRef: baseDesignRef as Parameters<typeof showAcceptedDesign>[0]["baseDesignRef"], rowsRef: gensRef, setMf, setOmf, setLayerCount,
        });
        setStatusMsg(message != null ? message : (wasRunning ? ts.statusStopped : ''));
    }, [ts, getDesignRevision, cancelRun]);

    const reconcileBaseWithEdits = useCallback(() => {
        reconcileStructuralBaseWithEdits({ designRef, baseDesignRef, baseRevRef, runOpenRef }, getDesignRevision);
    }, [getDesignRevision]);

    const stopIfEdited = useStopOnEdit(getDesignRevision, baseRevRef, activeRunRef, stopOpt, { setMf, setOmf });
    const runOpt = useCallback(() => {
        startWindowRun({
            cfgRef, runningRef, activeRunRef, abortRef, designRef, operandsRef,
            savedDesignRef, baseDesignRef, gensRef, genCountRef, trendRef, runsRef, runOpenRef,
            updateDesignRef, checkpointRef, selectedCatsRef, excludedMatsRef,
            saveCache, stopOpt, stopIfEdited, reconcileBaseWithEdits, ts,
            setRunning, setIter, setTemp, setAccRate, setMf, setMfBest,
            setOmf, setOmfBest, setLayerCount, setGenerations, setTopDesigns,
            setTrend, setCanReset, setStatusMsg, setReheats, setSeed,
        });
    }, [stopOpt, stopIfEdited, reconcileBaseWithEdits, t]);

    // Push the display state that follows from the current generation list.
    function syncFromGens() {
        const gens = gensRef.current;
        setGenerations(gens.slice());
        setTopDesigns(computePareto(gens));
        setMfBest(gens.length ? Math.min(...gens.map(g => g.mf)) : null);
        setOmfBest(minOmfOf(gens));
        setTrend(trendRef.current.slice());
    }

    // Reset undoes ONE Run press: it restores the design that press started from
    // and drops its rows, leaving earlier runs alone, so pressing it again steps
    // back another run (synthesisShared/runBlocks.js).
    const resetOpt = useCallback(() => {
        stopOpt('');
        const undone = undoRunBlock(runsRef.current, gensRef.current);
        if (!undone) return;
        runsRef.current = undone.runs;
        gensRef.current = undone.gens;
        updateDesign({
            frontLayers: undone.baseline.frontLayers,
            backLayers: undone.baseline.backLayers,
        });
        const prev = activeBaseline(runsRef.current);
        savedDesignRef.current = prev;
        baseDesignRef.current = null;
        runOpenRef.current = false;
        const last = gensRef.current[gensRef.current.length - 1] || null;
        genCountRef.current = last?.genNum ?? 0;
        // The trend is one curve over the whole session, so an undone run takes
        // its samples with it.
        trendRef.current = trendRef.current.filter(point => point.runNum !== undone.runNum);
        syncFromGens();
        setMf(last?.mf ?? null);
        setOmf(last?.omf ?? null);
        setIter(0);
        setTemp(null);
        setAccRate(null);
        setLayerCount(last?.layerCount
            ?? (undone.baseline.frontLayers.length + undone.baseline.backLayers.length));
        setCanReset(!!prev);
        setStatusMsg(ts.runSeparator(undone.runNum) + ' ✕');
        if (runsRef.current.length) saveCache(); else clearCached(designRef.current?.id);
    }, [stopOpt, updateDesign, ts]);

    // Clear history: forget every run block and every row, and leave the design
    // exactly where it is.
    const clearHistoryOpt = useCallback(() => {
        stopOpt('');
        clearCached(designRef.current?.id);
        runsRef.current = [];
        runOpenRef.current = false;
        savedDesignRef.current = null;
        baseDesignRef.current = null;
        gensRef.current = [];
        genCountRef.current = 0;
        trendRef.current = [];
        syncFromGens();
        setMf(null);
        setOmf(null);
        setIter(0);
        setTemp(null);
        setAccRate(null);
        setLayerCount((designRef.current?.[sideKeyFor(designRef.current as Parameters<typeof sideKeyFor>[0])] || []).length);
        setCanReset(false);
        setStatusMsg('');
    }, [stopOpt]);

    const handleRestore = useCallback((generation: Row) => {
        stopOpt('');
        applySnapshotToDesign(generation, { designRef, baseDesignRef }, updateDesign);
        setMf(generation.mf);
        setOmf(generation.omf ?? null);
        setLayerCount(generation.layerCount);
    }, [stopOpt, updateDesign]);

    const bestOpt = useCallback(() => {
        if (!gensRef.current.length) return;
        const best = gensRef.current.reduce((a, b) => (a.mf <= b.mf ? a : b));
        handleRestore(best);
    }, [handleRestore]);

    const onToggleKind = useCallback((kind: string) => {
        setKinds(previous => {
            const next = new Set(previous);
            if (next.has(kind)) next.delete(kind);
            else next.add(kind);
            if (next.size === 0) next.add(kind);
            saveKinds(next);
            return next;
        });
    }, []);

    const bestMFVal = gensRef.current.length ? Math.min(...gensRef.current.map(g => g.mf)) : (mf ?? Infinity);

    return {
        ts,
        maxIter, setMaxIter, targetMF, setTargetMF, T0, setT0, jitterPct, setJitterPct,
        refineIter, setRefineIter, dMin, setDMin, maxMNT, addMaxNm, setAddMax, maxLayers, setMaxLayers,
        deepMode, setDeepMode, deepMaxMin, setDeepMaxMin, reheats, kinds, onToggleKind, seed, setSeed,
        selectedCats, handleToggleCat, handleSelectAllCats, handleClearCats,
        excludedMats, handleToggleMat,
        running, iter, temp, accRate, mf, mfBest, omf, omfBest, layerCount,
        generations, topDesigns, trend, canReset, statusMsg, bestMFVal,
        runOpt, stopOpt, resetOpt, handleRestore, bestOpt,
        clearHistoryOpt, hasHistory: generations.length > 0,
    };
}
