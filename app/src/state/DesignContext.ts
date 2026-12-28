/**
 * Shared React context for the active thin-film design.
 *
 * Supports multiple designs keyed by ID (one per project explorer item).
 * All tool windows call useDesign() to read/write the currently active design.
 */

import type { ReactNode, Dispatch, SetStateAction } from 'react';
import type { SavedDesign, SavedLayer } from '../utils/io/newDesign.js';

declare const React: typeof import('react');
const { createContext, useContext, useState, useCallback, useEffect, useMemo } = React;

import { mirrorLayers } from '../utils/physics/optimizer/layerOps.js';
import { resolveEvalMode } from '../utils/physics/evalMode.js';
import { withHerpinRecords } from '../utils/materials/designMaterials.js';
import { useCatalogFollowing, useCatalogRevision } from '../utils/materials/useCatalogRevision.js';
import { REFRESH_ALL, useRefreshRevision } from './refreshAll.js';
import { historySnapshot, sameStacks, trackCandidate } from './candidateLayers.js';
import { decideDesignApply, type DesignState, type RunDesignStart } from './runDesignApply.js';
import { makeDefaultDesign, ensureLayerIds, copyLayerWithFreshIds } from '../utils/io/newDesign.js';

type Design = SavedDesign;
type Designs = Record<string, Design>;
export type WriteOptions = {
    transient?: boolean;
    grouped?: boolean;
    compareDirty?: boolean;
    candidate?: boolean;
    ifCurrentLayers?: Design;
};
type DesignUpdater = Design | ((current: Design) => Design);
type SetDesign = (updater: DesignUpdater, opts?: WriteOptions) => void;
type WriteDesign = (id: string, design: Design, opts?: WriteOptions) => void;
type ApplyRunDesign = (start: RunDesignStart, design: Design) =>
    { reason: NonNullable<ReturnType<typeof decideDesignApply>['reason']> } | { design: Design };
type Side = 'front' | 'back';
type History = { entries: (Design | null)[]; currentIndex: number };
type DesignSourceProps = { activeDesignId?: string | null } & (
    { designs: Designs; onDesignChange: WriteDesign; getDesignState: () => DesignState } |
    { designs?: null; onDesignChange?: null; getDesignState?: never }
);
type ProviderProps = DesignSourceProps & {
    children?: ReactNode; folders?: object | null;
    editRevisions?: ReturnType<typeof createDesignRevisions>;
    onCheckpoint?: (id: string | null) => void; historyView?: History | null;
    onJumpToHistory?: (index: number) => void;
};
type ContextValue = {
    design: Design; designs: Designs; catalogRevision: number; folders: object | null;
    activeDesignId: string | null; hasActiveDesign: boolean;
    updateDesign: (patch: Partial<Design>, opts?: WriteOptions) => Design | void;
    applyRunDesign: ApplyRunDesign;
    checkpoint: () => void; history: History; jumpToHistory: (index: number) => void;
    removeLayer: (side: Side, layerId: string) => void;
    updateLayer: (side: Side, layerId: string, patch: Partial<SavedLayer>) => void;
    moveLayer: (side: Side, layerId: string, direction: string) => void;
    duplicateLayer: (side: Side, layerId: string) => void;
    evalMode: 'front' | 'back' | 'total'; isOptimizing: boolean;
    beginOptimization: () => void; endOptimization: () => void;
    liveUpdate: boolean; setLiveUpdate: Dispatch<SetStateAction<boolean>>;
    getDesignRevision: (id?: string | null) => number;
    getDesignState: () => DesignState;
};

export { makeDefaultDesign, ensureLayerIds };

/**
 * In symmetric mode the two coatings are one physical stack: the same coating on
 * both substrate faces (Macleod §2.6.4), so the stored back layers must remain
 * the mirror of the front. Optimizers derive that mirror on the fly, but save,
 * report and export paths read the stored back stack — if it is left stale, two
 * windows evaluate different designs.
 *
 * The mirror is recomputed whenever the layers or the mode change. Any back
 * stack supplied by the caller is replaced: in this mode the back side is
 * derived, not edited. `mirrorLayers` is deterministic (ids are the front ids
 * under a `b-` prefix), so repeated writes produce identical content.
 */
function withSymmetricBack(previous: Design, next: Design): Design {
    if (next.surfaceMode !== 'symmetric') return next;
    const unchanged = previous.surfaceMode === 'symmetric'
        && next.frontLayers === previous.frontLayers
        && next.backLayers === previous.backLayers;
    if (unchanged) return next;
    return { ...next, backLayers: mirrorLayers(next.frontLayers || []) };
}

// ── Context ────────────────────────────────────────────────────────────────────

export const DesignContext = createContext<ContextValue | null>(null);

export function useDesign() {
    const ctx = useContext(DesignContext);
    if (!ctx) throw new Error('useDesign must be used inside DesignProvider');
    return ctx;
}

/**
 * A copy after every Refresh all, whatever materials the design uses, so every
 * window keyed on the design computes again against the files just read
 * (refreshAll.js). Again only what windows see.
 */
function useRefreshFollowing(design: Design, refreshRevision: number) {
    return useMemo(() => (refreshRevision > 0 ? { ...design } : design), [design, refreshRevision]);
}

// ── Provider state ─────────────────────────────────────────────────────────────

// The provider's own design, for a parent that passes no designs.
function useLocalDesigns() {
    const [designs, setDesigns] = useState<Designs>(() => {
        const d = makeDefaultDesign();
        return { [d.id]: d };
    });
    const [activeId] = useState(() => Object.keys(designs)[0] ?? null);
    const current = React.useRef(designs);
    const read = useCallback(() => ({ activeDesignId: activeId, designs: current.current }), [activeId]);
    const write = useCallback<WriteDesign>((id, design) => {
        current.current = { ...current.current, [id]: design };
        setDesigns(current.current);
    }, []);
    return { designs, activeId, read, write };
}

// Where the provider reads and writes designs, and which one is active: the
// parent's, when it owns them, with `activeDesignId` null while none is open;
// otherwise the provider's own.
function useDesignSource({ activeDesignId, designs, onDesignChange, getDesignState }: DesignSourceProps) {
    const local = useLocalDesigns();
    if (designs == null) return { controlled: false, ...local };
    const activeId = activeDesignId ?? null;
    return { controlled: true, designs, activeId, read: getDesignState, write: onDesignChange };
}

// Active-optimizer counter. Tool windows (Refinement / Needle / GE) call
// beginOptimization() on Run and endOptimization() on stop/finalize/unmount.
// Live-preview consumers (OpticalEvaluation) throttle their main-thread
// TMM + chart redraw while isOptimizing is true so worker progress
// messages don't saturate the UI thread.
function useOptimizerCount() {
    const [optimizerActive, setOptimizerActive] = useState(0);
    const count = React.useRef(0);
    const beginOptimization = useCallback(() => setOptimizerActive(++count.current), []);
    const endOptimization = useCallback(() => {
        count.current = Math.max(0, count.current - 1);
        setOptimizerActive(count.current);
    }, []);
    const optimizationActive = useCallback(() => count.current > 0, []);
    return { isOptimizing: optimizerActive > 0, optimizationActive, beginOptimization, endOptimization };
}

// History moves and manual edits must be visible to a running optimizer
// immediately, even when its next frame arrives before React renders.
export function createDesignRevisions() {
    const revisions = new Map<string | null, number>();
    const get = (id: string | null) => revisions.get(id) ?? 0;
    const bump = (id: string) => { revisions.set(id, get(id) + 1); };
    return { get, bump };
}

function useEditRevisions(activeId: string | null, shared?: ProviderProps['editRevisions']) {
    const [local] = useState(createDesignRevisions);
    const { get, bump } = shared ?? local;
    const getDesignRevision = useCallback(
        (id?: string | null) => get(id ?? activeId), [activeId, get]);
    const countEdit = useCallback((id: string, opts?: WriteOptions) => {
        if (!opts?.transient) bump(id);
    }, [bump]);
    // A design Refresh all replaced with what it read is an edit too, though
    // it reaches the store without passing through here.
    useEffect(() => {
        const onRefresh = (event: Event) => ((event as CustomEvent<{ changedIds?: string[] }>).detail?.changedIds || []).forEach(bump);
        window.addEventListener(REFRESH_ALL, onRefresh);
        return () => window.removeEventListener(REFRESH_ALL, onRefresh);
    }, [bump]);
    return { getDesignRevision, countEdit };
}

// What a write stores: the updater applied to `current`, with missing or
// duplicate layer ids backfilled at this single chokepoint so every layer
// producer (imports, wizards) is covered, and in symmetric mode the back stack
// derived from the front. The backfill is a cheap no-op when ids are already
// present and unique (the common path).
function storedDesign(current: Design, updater: DesignUpdater, opts?: WriteOptions) {
    let next = typeof updater === 'function' ? updater(current) : updater;
    if (!next || next === current) return next;
    // An ordinary edit cancels synthesis. Keep the edit and discard the trial
    // layers before deriving a symmetric back or recording another change.
    if (!opts?.transient && sameStacks(next, current)) next = historySnapshot(next);
    const f = ensureLayerIds(next.frontLayers);
    const b = ensureLayerIds(next.backLayers);
    const withIds = f !== next.frontLayers || b !== next.backLayers ? { ...next, frontLayers: f, backLayers: b } : next;
    return withSymmetricBack(current, withIds);
}

// A switch keeps the outgoing design as the rollback target. A rename
// can replace its object while retaining the same trial layers.
function nextDesign(id: string, previous: Design | undefined, updater: DesignUpdater, opts?: WriteOptions) {
    if (opts?.ifCurrentLayers && (!previous || !sameStacks(previous, opts.ifCurrentLayers))) return;
    if (opts?.candidate && !previous) return;
    const next = storedDesign(previous ?? makeDefaultDesign('New Design', id), updater, opts);
    if (opts?.candidate && previous) trackCandidate(previous, next);
    return next;
}

// The undo checkpoint and the History window's jump, for the active design.
// The placeholder shown while no design is active has no history, so with no
// active design both do nothing.
function useHistoryActions({ hasTarget, activeId, onCheckpoint, onJumpToHistory }: { hasTarget: boolean; activeId: string | null; onCheckpoint?: ProviderProps['onCheckpoint']; onJumpToHistory?: ProviderProps['onJumpToHistory'] }) {
    // Push a single undo checkpoint for the active design (pre-run snapshot).
    const checkpoint = useCallback(() => {
        if (hasTarget && typeof onCheckpoint === 'function') onCheckpoint(activeId);
    }, [hasTarget, onCheckpoint, activeId]);
    const jumpToHistory = useCallback((index: number) => {
        if (hasTarget && typeof onJumpToHistory === 'function') onJumpToHistory(index);
    }, [hasTarget, onJumpToHistory]);
    return { checkpoint, jumpToHistory };
}

// ── Layer operations (side = 'front' | 'back') ────────────────────────────────

// Apply `edit` to one side's layers. An edit that hands back the same array
// leaves the design as it was.
function editLayers(setDesign: SetDesign, side: Side, edit: (layers: SavedLayer[]) => SavedLayer[]) {
    const key = side === 'back' ? 'backLayers' : 'frontLayers';
    setDesign(prev => {
        const layers = edit(prev[key]);
        return layers === prev[key] ? prev : { ...prev, [key]: layers };
    });
}

// `layers` with one layer swapped with its neighbour above or below, or the
// same array when there is none there.
function movedLayers(layers: SavedLayer[], layerId: string, direction: string) {
    const idx = layers.findIndex(l => l.id === layerId);
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || target < 0 || target >= layers.length) return layers;
    const out = [...layers];
    [out[idx], out[target]] = [out[target]!, out[idx]!];
    return out;
}

// `layers` with a copy of one layer inserted below it, or the same array when
// no layer has that id.
function duplicatedLayers(layers: SavedLayer[], layerId: string) {
    const idx = layers.findIndex(l => l.id === layerId);
    if (idx < 0) return layers;
    const out = [...layers];
    out.splice(idx + 1, 0, copyLayerWithFreshIds(layers[idx]!));
    return out;
}

function useLayerOperations(setDesign: SetDesign) {
    const removeLayer = useCallback((side: Side, layerId: string) =>
        editLayers(setDesign, side, layers => layers.filter(l => l.id !== layerId)), [setDesign]);
    const updateLayer = useCallback((side: Side, layerId: string, patch: Partial<SavedLayer>) =>
        editLayers(setDesign, side, layers => layers.map(l => (l.id === layerId ? { ...l, ...patch } : l))), [setDesign]);
    const moveLayer = useCallback((side: Side, layerId: string, direction: string) =>
        editLayers(setDesign, side, layers => movedLayers(layers, layerId, direction)), [setDesign]);
    const duplicateLayer = useCallback((side: Side, layerId: string) =>
        editLayers(setDesign, side, layers => duplicatedLayers(layers, layerId)), [setDesign]);
    return { removeLayer, updateLayer, moveLayer, duplicateLayer };
}

// ── Provider ───────────────────────────────────────────────────────────────────
//
// Props:
//   activeDesignId:  which design is currently active (string), or null while
//                    the explorer has none selected
//   designs:         { [id]: designObject } external map owned by App
//   onDesignChange:  (id, newDesign) => void, called whenever active design mutates
//
// When activeDesignId changes, the provider switches to that design (creating
// a default one on first access).
//
// A parent that passes `designs` and `onDesignChange` owns the designs whether
// or not one is active. With none active, windows get a placeholder design that
// nothing keeps: every write to it is ignored and `hasActiveDesign` is false, so
// an import or an edit has no design to land in until the user opens one.
// An uncontrolled provider keeps one design of its own and makes it active.

export function DesignProvider(props: ProviderProps) {
    const { children, folders, onCheckpoint, historyView, onJumpToHistory } = props;
    const { controlled, designs: _designs, read, write, activeId: _activeId } = useDesignSource(props);
    const { isOptimizing, optimizationActive, beginOptimization, endOptimization } = useOptimizerCount();

    // Whether open windows follow a run as it proceeds (see useLiveDesign).
    // Off, they hold the design as it was when the run started and update once
    // when it stops; ordinary edits still redraw either way. One setting for
    // every window, so the switch reads the same wherever it is shown.
    const [liveUpdate, setLiveUpdate] = useState(true);

    // Stable fallback design when no item is selected yet
    const fallbackRef = React.useRef<Design | null>(null);
    if (!fallbackRef.current) fallbackRef.current = makeDefaultDesign();

    // The design the explorer has selected, and the placeholder shown instead
    // while it has none.
    const activeDesign = _activeId != null ? _designs[_activeId] : null;
    const catalogRevision = useCatalogRevision();
    const refreshRevision = useRefreshRevision();
    // A Herpin layer's material, which older files lack, is put back here, where
    // every window reads the design (see withHerpinRecords).
    const repaired = useMemo(() => withHerpinRecords(activeDesign || fallbackRef.current) as Design, [activeDesign]);
    const design = useRefreshFollowing(useCatalogFollowing(repaired, catalogRevision), refreshRevision);

    // Evaluation mode is DERIVED from the active design (surfaceMode + mfEvalMode),
    // not an independently-toggled state. This is the single source of truth that
    // every viewer / analysis window follows — see resolveEvalMode() in evalMode.js.
    // It is therefore per-design and persists with the project.
    const evalMode = resolveEvalMode(design);

    const { getDesignRevision, countEdit } = useEditRevisions(_activeId, props.editRevisions);

    const _setDesign = useCallback((updater: DesignUpdater, opts?: WriteOptions) => {
        if (_activeId == null) return;
        const previous = read().designs[_activeId];
        const next = nextDesign(_activeId, previous, updater, opts);
        if (next && next !== previous) {
            countEdit(_activeId, opts);
            write(_activeId, next, opts);
        }
        return next;
    }, [_activeId, read, write, countEdit]);

    // Compare and write against the same store state, even before React renders an earlier edit.
    const applyRunDesign = useCallback<ApplyRunDesign>((start, next) => {
        const decision = decideDesignApply(start, { ...read(), isOptimizing: optimizationActive() }, next);
        if (decision.reason) return { reason: decision.reason };
        const { id, stored, patch } = decision;
        const design = storedDesign(stored, { ...stored, ...patch });
        countEdit(id);
        write(id, design);
        return { design };
    }, [read, write, optimizationActive, countEdit]);

    // ── Design-level updates ──────────────────────────────────────────────────
    //
    // updateDesign(patch, opts):
    //   opts.transient === true → live preview; no undo-history entry is
    //   created (long-running tools call checkpoint() once, then stream
    //   transient updates so a single Ctrl+Z reverts the whole run).

    const updateDesign = useCallback((patch: Partial<Design>, opts?: WriteOptions) =>
        _setDesign(prev => ({ ...prev, ...patch }), opts),
    [_setDesign]);

    const { checkpoint, jumpToHistory } = useHistoryActions({
        hasTarget: controlled && _activeId != null, activeId: _activeId, onCheckpoint, onJumpToHistory,
    });
    // Undo/redo timeline for the active design + jump-to-state (History window).
    const history = historyView || { entries: [], currentIndex: -1 };

    const { removeLayer, updateLayer, moveLayer, duplicateLayer } = useLayerOperations(_setDesign);

    return React.createElement(DesignContext.Provider, {
        value: {
            design,
            // Every open design, the project folders they sit in, and which one
            // is active, for a window that reports on several designs at once.
            designs: _designs,
            // Changes whenever a catalog does; a window that computes from
            // several designs at once takes it as a dependency.
            catalogRevision,
            folders: folders || null,
            activeDesignId: _activeId,
            // Whether `design` is a real design rather than the placeholder.
            // The placeholder is a design nothing keeps, so a window that would
            // write to it, an import for instance, has nothing real to write to.
            hasActiveDesign: !!activeDesign,
            updateDesign, applyRunDesign,
            checkpoint,
            history, jumpToHistory,
            removeLayer, updateLayer, moveLayer, duplicateLayer,
            evalMode,
            isOptimizing, beginOptimization, endOptimization,
            liveUpdate, setLiveUpdate,
            getDesignRevision, getDesignState: read,
        }
    }, children);
}
