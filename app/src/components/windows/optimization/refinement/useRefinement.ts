import type { Dispatch, SetStateAction } from 'react';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { Best, HistoryEntry, LastRun, Stacks } from './sessionState.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Ref<T> = { current: T };
type Set<T> = Dispatch<SetStateAction<T>>;
type Id = string | number;
type Refs = { runningRef: Ref<boolean>; designRef: Ref<SavedDesign>; operandsRef: Ref<SavedMeritOperand[]>; cyclesRef: Ref<CycleChoice>; nRestartsRef: Ref<number>; perturbPctRef: Ref<number>; checkpointRef: Ref<(() => void) | null>; updateDesignRef: Ref<ReturnType<typeof useDesign>['updateDesign']>; baselineRef: Ref<boolean>; lastBestRef: Ref<Best | null>; abortRef: Ref<AbortController | null>; activeRunRef: Ref<object | null>; histRunCount: Ref<number>; seedRef: Ref<number | null> };
type Setters = { setMf: Set<number | null>; setMfBest: Set<number | null>; setMfInitial: Set<number | null>; setOmf: Set<number | null>; setOmfBest: Set<number | null>; setOmfInitial: Set<number | null>; setIter: Set<number>; setMfHistory: Set<LastRun['mfHistory']>; setRunning: Set<boolean>; setCanReset: Set<boolean>; setRestartIdx: Set<number>; setStopReason: Set<string | null>; setSelectedId: Set<Id | null>; setSavedDesign: Set<Stacks | null>; setHistEntries: Set<HistoryEntry[]>; setComputed: Set<(number | null)[]>; setEvaluationErrors: Set<(string | null)[]>; setEnvironmentValues: Set<unknown>; setSeed: Set<number | null>; setRunOwner: Set<Id | null>; setProvisional: Set<boolean[] | null>; setMfProvisional: Set<boolean> };
type Env = { refs: Refs; setters: Setters; methodRef: Ref<string | string[]> };
type Update = ReturnType<typeof useDesign>['updateDesign'];
type MeritValues = ReturnType<typeof useMeritValues> & { computed: (number | null)[]; errors: (string | null)[]; mf: number | null; omf: number | null };
type Edit = { id: Id; key: string; value: unknown };
// Hook powering the Refinement window: run/stop/reset lifecycle, the
// per-design Reset/history state (sessionState.js), and merit-operand table
// edits. Branching logic lives in the standalone functions below so the hook
// itself stays a thin composition of useState/useRef/useEffect wiring. The
// operand-array transforms it calls are in operandEdits.js, and how a run
// reaches the window is in windowRun.js.

import { useDesign } from '../../../../state/DesignContext.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import {
    editOperand, addOperands, insertOperandAt, duplicateOperands, deleteOperands, moveOperand,
} from './operandEdits.js';
import { loadMethod, saveMethod } from './refinementConfig.js';
import { DEFAULT_SETTINGS, type CycleChoice } from '../../../../utils/refinement/methods.js';
import { clearRefinement, readRefinement, writeRefinement } from './sessionState.js';
import { busyInAnotherWindow, useOtherRefinementWriter } from './designWriter.js';
import { startWindowRun } from './windowRun.js';
import { useMeritValues } from '../useMeritValues.js';
import { useWindowVisible } from '../../windowVisibility.js';

const { useState, useEffect, useRef, useCallback, useMemo } = React;

// Abort the run in flight: it stops every worker it has, terminating them even
// mid-compute, so no stopped run keeps stepping or writing the design.
function abortRun(env: Env) {
    env.refs.abortRef.current?.abort();
    env.refs.abortRef.current = null;
}

function stopRun(env: Env) {
    const { refs, setters } = env;
    refs.runningRef.current = false;
    setters.setRunning(false);
    setters.setRestartIdx(0);
    abortRun(env);
}

// Stop the run and let go of it: what it still reports while it unwinds no
// longer reaches the window. Reset, Restore, an operand edit, a design switch
// and closing the window do this; Stop and Best keep the run, so a method cut
// short by Stop still hands its best to Best.
function discardRun(env: Env) {
    env.refs.activeRunRef.current = null;
    stopRun(env);
}

// ── Per-design Reset/history state (sessionState.js) ────────────────────────
function commitBaselineTo(env: Env, sd: Stacks) {
    env.setters.setSavedDesign(sd);
    writeRefinement(env.refs.designRef.current?.id, { savedDesign: sd });
}

function addHistEntryTo(env: Env, entry: HistoryEntry) {
    env.setters.setHistEntries(prev => {
        const next = [...prev, entry];
        writeRefinement(env.refs.designRef.current?.id, { histEntries: next });
        return next;
    });
}

// Counts Run presses on the design; returns the new run's number.
function bumpRunCountOf(env: Env) {
    const { histRunCount, designRef } = env.refs;
    histRunCount.current += 1;
    writeRefinement(designRef.current?.id, { histRunCount: histRunCount.current });
    return histRunCount.current;
}

function clearRefineCacheOf(env: Env) {
    clearRefinement(env.refs.designRef.current?.id);
}

// What a run leaves on screen: iterations, end reason, merit trend, best and
// initial merit, and the layers Best applies. It is kept per design, so a
// design switch shows that design's own last run, or none, and Best acts on the
// result of the design on screen.
const NO_RUN = Object.freeze({
    iter: 0, stopReason: null, mfHistory: [], mfBest: null, mfInitial: null,
    omfBest: null, omfInitial: null, lastBest: null,
});

function showRun(env: Env, designId: Id | null, run: LastRun | null | undefined) {
    const { refs, setters } = env;
    const shown = run || NO_RUN;
    setters.setIter(shown.iter);
    setters.setStopReason(shown.stopReason);
    setters.setMfHistory(shown.mfHistory);
    setters.setMfBest(shown.mfBest);
    setters.setMfInitial(shown.mfInitial);
    setters.setOmfBest(shown.omfBest);
    setters.setOmfInitial(shown.omfInitial);
    refs.lastBestRef.current = shown.lastBest;
    setters.setRunOwner(designId);
}

// Rehydrate Reset/Best/history and the last run for the current design id
// after a remount or a design change.
function hydrateFromCache(env: Env, designId: Id | null | undefined) {
    const { refs, setters } = env;
    const stored = readRefinement(designId);
    if (stored) {
        setters.setSavedDesign(stored.savedDesign);
        setters.setHistEntries(stored.histEntries);
        refs.histRunCount.current = stored.histRunCount;
        setters.setCanReset(!!stored.savedDesign && !refs.runningRef.current);
        refs.baselineRef.current = !!stored.savedDesign;
    } else {
        setters.setSavedDesign(null);
        setters.setHistEntries([]);
        refs.histRunCount.current = 0;
        setters.setCanReset(false);
        refs.baselineRef.current = false;
    }
    showRun(env, designId ?? null, stored?.lastRun);
}

const NO_VALUES = Object.freeze({ computed: [], errors: [], provisional: null, mf: null, omf: null, mfProvisional: false });

/**
 * Puts the merit table's values (useMeritValues.js) on screen. During the
 * window's own run (`running`) the loop owns MF and OMF, which it reports as
 * the optimizer's own values, so only the per-operand values are shown. While
 * a run is followed (`following`) the values lag it under a cone, as they come.
 * Otherwise, while the cone evaluation is under way, nothing is shown: the last
 * values were for another design, and the readout would set their MF beside
 * the run's best. `failedText` replaces the errors when that evaluation fails.
 * On a design with environments each environment's values go with them, for
 * the table's value and share columns.
 */
export function showMeritValues(setters: Setters, values: MeritValues, { running, following }: { running: boolean; following: boolean }, failedText: string) {
    const v = values.busy && !running && !following ? NO_VALUES : values;
    setters.setComputed(v.computed);
    setters.setEvaluationErrors(values.failed ? [failedText] : v.errors);
    setters.setEnvironmentValues((v as typeof values & { environments?: unknown }).environments ?? null);
    setters.setProvisional(v.provisional);
    if (running) return;
    setters.setMf(v.mf); setters.setOmf(v.omf);
    setters.setMfProvisional(v.mfProvisional);
}

// The `ctx` bag windowRun.js starts a run with. It bundles the refs, state
// setters, cache helpers, and the locale table so the run's window side can
// stay a plain function in its own module instead of a closure over this hook's
// scope.
function buildRunCtx(env: Env, t: typeof en) {
    const { refs, setters } = env;
    return {
        ...refs,
        methodRef: env.methodRef,
        commitBaseline: (sd: Stacks) => commitBaselineTo(env, sd),
        bumpRunCount:   () => bumpRunCountOf(env),
        addHistEntry:   (entry: HistoryEntry) => addHistEntryTo(env, entry),
        // A run's MF is the optimizer's own, read at every row's Step.
        setMf: (value: number | null) => { setters.setMfProvisional(false); setters.setMf(value); },
        setMfBest: setters.setMfBest, setMfInitial: setters.setMfInitial,
        setOmf: setters.setOmf, setOmfBest: setters.setOmfBest, setOmfInitial: setters.setOmfInitial,
        setIter: setters.setIter, setMfHistory: setters.setMfHistory, setRunning: setters.setRunning,
        setCanReset: setters.setCanReset, setRestartIdx: setters.setRestartIdx, setStopReason: setters.setStopReason,
        setSeed: setters.setSeed,
        t,
    };
}

// ── Run start ─────────────────────────────────────────────────────────────────
// A row that cannot be evaluated refuses the run in its own check
// (runRefinement.js prepare), whose message the end-of-run badge names; the
// table keeps showing what it reads itself (useMeritValues.js).
function startRun(env: Env, buildCtx: () => Parameters<typeof startWindowRun>[0]) {
    const { refs } = env;
    if (refs.runningRef.current) return;
    const curDes = refs.designRef.current;
    const enabled = (refs.operandsRef.current || []).filter(op => op.enabled);
    if (!curDes || enabled.length === 0) { env.setters.setStopReason('noOperands'); return; }
    startWindowRun(buildCtx());
}

function performReset(env: Env, savedDesign: Stacks | null, updateDesign: Update) {
    if (busyInAnotherWindow(env.refs.designRef.current.id, env.refs.abortRef.current)) return;
    const { refs, setters } = env;
    discardRun(env);
    // Best has nothing to apply after Reset, also once the window shows this
    // design again.
    refs.lastBestRef.current = null;
    if (savedDesign) {
        // Committed (non-transient) so Reset itself is undoable.
        updateDesign({ frontLayers: savedDesign.frontLayers, backLayers: savedDesign.backLayers });
        setters.setSavedDesign(null);
    }
    setters.setIter(0);
    setters.setMf(null);
    setters.setMfBest(null);
    setters.setMfInitial(null);
    setters.setOmf(null);
    setters.setOmfBest(null);
    setters.setOmfInitial(null);
    setters.setMfHistory([]);
    setters.setStopReason(null);
    setters.setCanReset(false);
    setters.setComputed([]);
    setters.setEvaluationErrors([]);
    setters.setEnvironmentValues(null);
    setters.setHistEntries([]);
    refs.histRunCount.current = 0;
    clearRefineCacheOf(env);
    refs.baselineRef.current = false;
}

// Apply the best design the run has produced, on the sides that run optimized
// (windowRun.js records them). Best has a design once the run reports a best: at
// each DLS progress step that improves on it, and at the end of each method of
// the method flow; it then works while the run is in flight and after a Stop.
function applyBest(env: Env, updateDesign: Update) {
    if (busyInAnotherWindow(env.refs.designRef.current.id, env.refs.abortRef.current)) return;
    const best = env.refs.lastBestRef.current;
    if (!best || !best.sides) return;
    stopRun(env);
    updateDesign(Object.fromEntries(best.sides.map(side => [side, best[side]])));
}

function restoreHistoryEntry(env: Env, entry: HistoryEntry, updateDesign: Update) {
    if (busyInAnotherWindow(env.refs.designRef.current.id, env.refs.abortRef.current)) return;
    const { refs, setters } = env;
    discardRun(env);
    // Best has nothing to apply over a restored row, also once the window shows
    // this design again.
    refs.lastBestRef.current = null;
    setters.setCanReset(false);
    refs.baselineRef.current = false;
    updateDesign(JSON.parse(JSON.stringify(entry.stacks)));
    setters.setMfHistory([]);
    setters.setIter(0);
    setters.setMf(null);
    setters.setMfBest(null);
    setters.setMfInitial(null);
    setters.setOmf(null);
    setters.setOmfBest(null);
}

// Any operand edit ends the current run session: stop and let go of the run,
// and clear the Reset baseline so the next Run re-checkpoints.
function haltAndInvalidate(env: Env) {
    discardRun(env);
    env.setters.setCanReset(false);
    env.refs.baselineRef.current = false;
}

// ── Operand table edits (operandEdits.js transforms) ─────────────────────────
function applyEdit(env: Env, updateDesign: Update, edit: Edit) {
    haltAndInvalidate(env);
    updateDesign({ meritOperands: editOperand(env.refs.operandsRef.current, edit.id, edit.key, edit.value) });
}

// A paste over many cells is one change to the design. Applied one at a time,
// each edit would start from the operand list of the last render and undo the
// edit before it.
function applyEditMany(env: Env, updateDesign: Update, edits: Edit[]) {
    haltAndInvalidate(env);
    updateDesign({
        meritOperands: edits.reduce((list, edit) => editOperand(list, edit.id, edit.key, edit.value), env.refs.operandsRef.current),
    });
}

function applyAdd(env: Env, updateDesign: Update, data: Partial<SavedMeritOperand> | null | undefined, atIndex?: number) {
    haltAndInvalidate(env);
    const res = addOperands(env.refs.operandsRef.current, data, atIndex);
    if (!res) return;
    updateDesign({ meritOperands: res.next });
    env.setters.setSelectedId(res.selectId!);
}

function applyInsertAt(env: Env, updateDesign: Update, insertIdx: number) {
    haltAndInvalidate(env);
    const res = insertOperandAt(env.refs.operandsRef.current, insertIdx);
    updateDesign({ meritOperands: res.next });
    env.setters.setSelectedId(res.selectId!);
}

function applyDuplicate(env: Env, updateDesign: Update, ids: Id[]) {
    haltAndInvalidate(env);
    const res = duplicateOperands(env.refs.operandsRef.current, ids);
    if (!res) return;
    updateDesign({ meritOperands: res.next });
    if (res.selectId) env.setters.setSelectedId(res.selectId!);
}

function applyDelete(env: Env, updateDesign: Update, ids: Id[]) {
    haltAndInvalidate(env);
    updateDesign({ meritOperands: deleteOperands(env.refs.operandsRef.current, ids) });
    env.setters.setSelectedId(null);
}

function applyMove(env: Env, updateDesign: Update, selectedId: Id | null, dir: number) {
    const next = moveOperand(env.refs.operandsRef.current, selectedId, dir);
    if (next) updateDesign({ meritOperands: next });
}

// ── Sub-hooks (each a real top-level closure, so its guards/branches don't
// roll up into the composing hook below) ────────────────────────────────────

// Stop on a real design switch, then (re)hydrate Reset/Best/history and the
// last run from the module cache. This also runs on first mount, so switching
// docking windows and coming back restores the run baseline instead of greying
// out Reset.
function useDesignCacheSync({ design, env }: { design: SavedDesign; env: Env }) {
    const lastDesignId = useRef<string | null>(null);
    useEffect(() => {
        const switched = lastDesignId.current && lastDesignId.current !== design?.id;
        if (switched) discardRun(env);
        lastDesignId.current = design?.id ?? null;
        hydrateFromCache(env, design?.id);
    }, [design?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Store the run on screen as the last run of the design it belongs to. The
// owner changes only when a design's own run is put on screen, so a readout
// still showing the previous design is never stored under the next one.
function useRunRecord({ runOwner, run, env }: { runOwner: Id | null; run: Omit<LastRun, "lastBest">; env: Env }) {
    useEffect(() => {
        writeRefinement(runOwner, { lastRun: { ...run, lastBest: env.refs.lastBestRef.current } });
    }, [runOwner, run]); // eslint-disable-line react-hooks/exhaustive-deps
}

// The merit table's values, from the sampled design, so the table follows an
// optimizer run at the live-preview cadence (useMeritValues.js). Between runs
// they are the whole display; during a run, the per-operand values
// (showMeritValues). Returns whether the cone evaluation is under way while no
// run is followed; during one it restarts with every frame.
function useOperandDisplaySync({ operands, running, env, t }: { operands: SavedMeritOperand[]; running: boolean; env: Env; t: typeof en }) {
    const { design: liveDesign, preview } = useLiveDesign();
    const values = useMeritValues(liveDesign, operands, preview);

    useEffect(() => {
        showMeritValues(env.setters, values as MeritValues, { running, following: preview }, t.meritFunctionEditor.evaluationFailed);
    }, [values, running, preview]); // eslint-disable-line react-hooks/exhaustive-deps
    return values.busy && !preview;
}

function useWorkerLifecycle({ env, running, beginOptimization, endOptimization }: { env: Env; running: boolean; beginOptimization: () => void; endOptimization: () => void }) {
    const stopOpt = useCallback(() => stopRun(env), []); // eslint-disable-line react-hooks/exhaustive-deps

    // Stop the run when this component unmounts.
    // Without this, its workers keep reporting to the unmounted closure, where
    // runningRef.current is still true, and push transient design changes in
    // the background while the remounted instance shows a stale "Run" button.
    // A run can't be resumed (see sessionState.js), so the correct behavior is
    // a clean stop; the design keeps the last applied thicknesses and
    // Reset/history persist via the cache.
    useEffect(() => () => {
        env.refs.runningRef.current = false;
        env.refs.activeRunRef.current = null;
        abortRun(env);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // While the DLS is running, flip the global isOptimizing flag so live-
    // preview consumers (OpticalEvaluation autoCalc) throttle their main-thread
    // TMM + chart redraw. Effect-cleanup also fires on unmount, so a tab
    // switch mid-run won't leave the counter stuck.
    useEffect(() => {
        if (!running) return;
        beginOptimization();
        return () => endOptimization();
    }, [running, beginOptimization, endOptimization]);

    return { stopOpt };
}

/**
 * F5 runs, or stops a run. A number box applies its value only when it is
 * left, so a run first takes the focus off whatever has it. The box applies
 * its value as it loses focus, and its setter writes the run's ref at once
 * (writeThrough), so the run starts with what was typed, as after a click on
 * Run.
 */
export function runShortcut(event: KeyboardEvent, { running, runOpt, stopOpt }: { running: boolean; runOpt: () => void; stopOpt: () => void }, doc = globalThis.document) {
    if (event.key !== 'F5') return;
    event.preventDefault();
    if (running) { stopOpt(); return; }
    (doc?.activeElement as HTMLElement | null)?.blur?.();
    runOpt();
}

/** A setter that writes `ref` as well as the state, so a run reads the value at once. */
export const writeThrough = <T>(ref: Ref<T>, set: Set<T>) => (value: T) => { ref.current = value; set(value); };

// Run dispatcher (Run button + F5) plus Stop/Reset/Best/history-restore.
function useRunActions({ env, running, buildCtx, savedDesign, updateDesign, stopOpt }: { env: Env; running: boolean; buildCtx: () => Parameters<typeof startWindowRun>[0]; savedDesign: Stacks | null; updateDesign: Update; stopOpt: () => void }) {
    const visible = useWindowVisible();
    const runOpt = useCallback(() => startRun(env, buildCtx), [buildCtx]); // eslint-disable-line react-hooks/exhaustive-deps
    const resetOpt = useCallback(() => performReset(env, savedDesign, updateDesign), [savedDesign, updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const bestOpt = useCallback(() => applyBest(env, updateDesign), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleRestore = useCallback((entry: HistoryEntry) => restoreHistoryEntry(env, entry, updateDesign), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!visible) return;
        const onKey = (e: KeyboardEvent) => runShortcut(e, { running, runOpt, stopOpt });
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [visible, running, runOpt, stopOpt]);

    return { runOpt, resetOpt, bestOpt, handleRestore };
}

// Merit-operand table edit handlers (shared design.meritOperands).
function useOperandHandlers({ env, updateDesign, selectedId }: { env: Env; updateDesign: Update; selectedId: Id | null }) {
    const handleEdit = useCallback((id: Id, key: string, value: unknown) => applyEdit(env, updateDesign, { id, key, value }), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleEditMany = useCallback((edits: Edit[]) => applyEditMany(env, updateDesign, edits), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleAdd = useCallback((data: Partial<SavedMeritOperand> | null | undefined, atIndex?: number) => applyAdd(env, updateDesign, data, atIndex), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleInsertAt = useCallback((insertIdx: number) => applyInsertAt(env, updateDesign, insertIdx), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleDuplicate = useCallback((ids: Id[]) => applyDuplicate(env, updateDesign, ids), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleDelete = useCallback((ids: Id[]) => applyDelete(env, updateDesign, ids), [updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleMoveUp = useCallback(() => applyMove(env, updateDesign, selectedId, -1), [selectedId, updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    const handleMoveDown = useCallback(() => applyMove(env, updateDesign, selectedId, +1), [selectedId, updateDesign]); // eslint-disable-line react-hooks/exhaustive-deps
    return { handleEdit, handleEditMany, handleAdd, handleInsertAt, handleDuplicate, handleDelete, handleMoveUp, handleMoveDown };
}

// ── Hook ───────────────────────────────────────────────────────────────────
export function useRefinement({ t }: { t: typeof en }) {
    const { design, updateDesign, checkpoint, beginOptimization, endOptimization } = useDesign();
    const operands = design?.meritOperands || [];

    const [selectedId,  setSelectedId]  = useState<Id | null>(null);
    const [computed,    setComputed]    = useState<(number | null)[]>([]);
    const [evaluationErrors, setEvaluationErrors] = useState<(string | null)[]>([]);
    const [environmentValues, setEnvironmentValues] = useState<unknown>(null);
    // Rows and MF read at a default step where a row has a Step of its own
    // (useMeritValues.js).
    const [provisional, setProvisional] = useState<boolean[] | null>(null);
    const [mfProvisional, setMfProvisional] = useState(false);
    const [mf,          setMf]          = useState<number | null>(null);
    const [mfBest,      setMfBest]      = useState<number | null>(null);
    const [mfInitial,   setMfInitial]   = useState<number | null>(null);
    // OMF (optical merit, no thickness constraints) — display-only, shown
    // alongside MF. The optimizer still minimizes the full MF.
    const [omf,         setOmf]         = useState<number | null>(null);
    const [omfBest,     setOmfBest]     = useState<number | null>(null);
    const [omfInitial,  setOmfInitial]  = useState<number | null>(null);
    const [iter,        setIter]        = useState(0);
    const [mfHistory,   setMfHistory]   = useState<LastRun["mfHistory"]>([]);
    const [running,     setRunning]     = useState(false);
    const [stopReason,  setStopReason]  = useState<string | null>(null);
    const [canReset,    setCanReset]    = useState(false);
    const [savedDesign, setSavedDesign] = useState<Stacks | null>(null);
    const [histEntries, setHistEntries] = useState<HistoryEntry[]>([]);
    const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
    // The design whose run the readout and trend show (useRunRecord).
    const [runOwner,    setRunOwner]    = useState<Id | null>(null);
    const histRunCount  = useRef(0);

    // Method selector (persisted as a global app setting) + multi-start params.
    const [method,      setMethod]      = useState(loadMethod);
    const [nRestarts,   setNRestarts]   = useState<number>(DEFAULT_SETTINGS.nRestarts);
    const [perturbPct,  setPerturbPct]  = useState<number>(DEFAULT_SETTINGS.perturbPct);
    const [restartIdx,  setRestartIdx]  = useState(0);
    const [cycles, setCycles] = useState<CycleChoice>({ mode: 'automatic', custom: 100 });
    // Seed of the stochastic methods, null to draw a fresh one; a run shows the
    // seed it drew here.
    const [seed,        setSeed]        = useState<number | null>(null);

    const runningRef      = useRef(false);
    const abortRef        = useRef<AbortController | null>(null);   // AbortController of the run in flight
    const otherWriter = useOtherRefinementWriter(design?.id, abortRef);
    const activeRunRef    = useRef<object | null>(null);   // the latest run started (windowRun.js)
    const lastBestRef     = useRef<Best | null>(null);   // { mfBest, omf, frontLayers, backLayers }: what Best applies
    const baselineRef     = useRef(false);  // run baseline/checkpoint already taken this session
    const operandsRef     = useRef(operands);
    const designRef       = useRef(design);
    const updateDesignRef = useRef(updateDesign);

    const methodRef      = useRef(method);
    const nRestartsRef   = useRef<number>(DEFAULT_SETTINGS.nRestarts);
    const perturbPctRef  = useRef<number>(DEFAULT_SETTINGS.perturbPct);
    const cyclesRef      = useRef(cycles);
    const seedRef        = useRef(seed);
    useEffect(() => { seedRef.current = seed; }, [seed]);
    useEffect(() => { methodRef.current = method; saveMethod(method); }, [method]);
    useEffect(() => { nRestartsRef.current  = nRestarts;  }, [nRestarts]);
    useEffect(() => { perturbPctRef.current = perturbPct; }, [perturbPct]);

    const checkpointRef = useRef(checkpoint);

    useEffect(() => { operandsRef.current     = operands;      }, [operands]);
    useEffect(() => { designRef.current       = design;        }, [design]);
    useEffect(() => { updateDesignRef.current = updateDesign;  }, [updateDesign]);
    useEffect(() => { checkpointRef.current   = checkpoint;    }, [checkpoint]);
    useEffect(() => { setSelectedHistoryId(null); }, [design?.id]);
    useEffect(() => { if (running) setSelectedHistoryId(null); }, [running]);

    // `env` bundles the refs and state setters the extracted step functions and
    // the runner `ctx` need. Rebuilt each render, but every property inside is
    // itself a stable ref or setState function, so callbacks that close over it
    // stay correct across renders regardless of which render's `env` they hold.
    const refs = {
        runningRef, designRef, operandsRef, cyclesRef,
        nRestartsRef, perturbPctRef, checkpointRef, updateDesignRef,
        baselineRef, lastBestRef, abortRef, activeRunRef, histRunCount, seedRef,
    };
    const setters = {
        setMf, setMfBest, setMfInitial, setOmf, setOmfBest, setOmfInitial,
        setIter, setMfHistory, setRunning, setCanReset, setRestartIdx, setStopReason,
        setSelectedId, setSavedDesign, setHistEntries, setComputed, setEvaluationErrors, setEnvironmentValues, setSeed,
        setRunOwner, setProvisional, setMfProvisional,
    };
    const env: Env = { refs, setters, methodRef };

    useDesignCacheSync({ design, env });
    const run = useMemo(() => ({ iter, stopReason, mfHistory, mfBest, mfInitial, omfBest, omfInitial }),
        [iter, stopReason, mfHistory, mfBest, mfInitial, omfBest, omfInitial]);
    useRunRecord({ runOwner, run, env });
    const evaluating = useOperandDisplaySync({ operands, running, env, t });

    const { stopOpt } = useWorkerLifecycle({ env, running, beginOptimization, endOptimization });

    const buildCtx = useCallback(() => buildRunCtx(env, t), [t]); // eslint-disable-line react-hooks/exhaustive-deps

    const { runOpt, resetOpt, bestOpt, handleRestore } = useRunActions({
        env, running, buildCtx, savedDesign, updateDesign, stopOpt,
    });

    const handleHistorySelect = useCallback((entry: HistoryEntry) => {
        if (entry?.mfHistory?.length)
            setSelectedHistoryId(current => current === entry.id ? null : entry.id);
    }, []);
    const handleHistoryRestore = useCallback((entry: HistoryEntry) => {
        if (entry?.mfHistory?.length) setSelectedHistoryId(entry.id);
        handleRestore(entry);
    }, [handleRestore]);

    const {
        handleEdit, handleEditMany, handleAdd, handleInsertAt, handleDuplicate, handleDelete, handleMoveUp, handleMoveDown,
    } = useOperandHandlers({ env, updateDesign, selectedId });

    const selectedHistory = histEntries.find(entry => entry.id === selectedHistoryId);
    const plotHistory = selectedHistory?.mfHistory?.length ? selectedHistory.mfHistory : mfHistory;

    return {
        design, operands, selectedId, setSelectedId, computed, evaluationErrors, environmentValues, provisional, mfProvisional,
        evaluating: evaluating && !running,
        running, otherWriter, iter, mf, mfBest, mfInitial, omf, omfBest, canReset: canReset && !otherWriter,
        method, nRestarts, perturbPct, restartIdx, cycles, stopReason, seed,
        mfHistory, plotHistory, histEntries, selectedHistoryId,
        onRun: runOpt, onStop: stopOpt, onReset: resetOpt, onBest: bestOpt,
        onMethod: setMethod, onNRestarts: writeThrough(nRestartsRef, setNRestarts),
        onPerturbPct: writeThrough(perturbPctRef, setPerturbPct), onCycles: writeThrough(cyclesRef, setCycles),
        onSeed: writeThrough(seedRef, setSeed),
        onEdit: handleEdit, onEditMany: handleEditMany, onAdd: handleAdd, onInsertAt: handleInsertAt, onDuplicate: handleDuplicate,
        onDelete: handleDelete, onMoveUp: handleMoveUp, onMoveDown: handleMoveDown,
        onSelectHistory: handleHistorySelect, onRestore: handleHistoryRestore,
    };
}
