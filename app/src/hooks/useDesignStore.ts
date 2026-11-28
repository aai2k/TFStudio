/**
 * The open designs and their undo/redo history.
 *
 * Holds every design the session has in memory, which one is active, which of
 * them differ from their last save on disk, and the per-design past/future
 * stacks. Edits arrive here from DesignContext; nothing in this file writes a
 * .tfs, only the debounced localStorage session.
 *
 * Each operation below takes the same `s`: the refs the stacks live in and the
 * state setters. The stacks are mutated in place and the setters run in one
 * step, so an edit cannot be seen half-applied.
 */

import { makeDefaultDesign } from '../state/DesignContext.js';
import { updateDirtyDesigns } from '../utils/io/projectPersistence.js';
import { sessionEntryFor } from '../utils/io/sessionMerge.js';
import { writeSessionEntry, MAX_HISTORY } from '../utils/io/appSession.js';
import { appendDistinctSnapshot } from '../utils/history.js';
import { CATALOGS_CHANGED } from '../utils/materials/catalogManager.js';
import { keepRemovedMaterials } from '../utils/materials/keepRemovedMaterials.js';
import { followedDesigns, followsBeyondFile } from '../utils/materials/catalogStamps.js';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { SavedDesign, SavedMaterial } from '../utils/io/newDesign.js';
declare const React: typeof import('react');
type Designs = Record<string, SavedDesign>;
type History = { past: SavedDesign[]; future: SavedDesign[] };
type Histories = Record<string, History>;
type Dirty = Record<string, boolean>;
type Ref<T> = MutableRefObject<T>;
type WriteOptions = { transient?: boolean; compareDirty?: boolean };
type Store = {
    designsRef: Ref<Designs>; historyRef: Ref<Histories>;
    setDesigns: Dispatch<SetStateAction<Designs>>; setDirtyDesigns: Dispatch<SetStateAction<Dirty>>;
    bumpHistory: () => void; scheduleSessionSave: (id: string) => void;
    recomputeDirty: (id: string, design: SavedDesign) => void;
};
type SessionRefs = Pick<Store, 'designsRef' | 'historyRef'> & {
    diskDesignsRef: Ref<Designs>; sessionDueRef: Ref<Set<string>>; sessionFullRef: Ref<boolean>;
    onSessionFullRef: Ref<(() => void) | undefined>;
};
type CatalogRefs = Pick<Store, 'designsRef' | 'setDesigns' | 'scheduleSessionSave'>;
type FollowRefs = CatalogRefs & { diskDesignsRef: Ref<Designs> };
type MaterialCopies = Record<string, SavedMaterial>;

const { useState, useEffect, useRef, useCallback } = React;

const SESSION_DEBOUNCE_MS = 500;
const SESSION_MAX_WAIT_MS = 2000;

// The design's stacks, created empty the first time it is edited.
function historyFor(s: Store, id: string): History {
    if (!s.historyRef.current[id]) s.historyRef.current[id] = { past: [], future: [] };
    return s.historyRef.current[id]!;
}

/**
 * An explicit undo checkpoint. Long-running tools (Refinement / Needle /
 * Gradual Evolution) push ONE of these before they start, then stream their
 * per-iteration previews as transient changes, so a single Ctrl+Z returns to
 * the pre-run state instead of stepping through thousands of sub-nm
 * micro-iterations.
 */
function pushCheckpoint(s: Store, id: string) {
    const hist = historyFor(s, id);
    const cur  = s.designsRef.current[id];
    if (!cur) return;
    hist.past   = appendDistinctSnapshot(hist.past, cur, MAX_HISTORY);
    hist.future = [];
    s.bumpHistory();
    s.scheduleSessionSave(id);
}

/**
 * A design change from DesignContext: push to the per-design undo history and
 * save the session. No disk write.
 *
 * `opts.transient` updates the working state only and creates no history entry;
 * that is what a live optimization preview is, and it pairs with a checkpoint
 * pushed before the run. `opts.compareDirty` compares a transient change with
 * the disk copy all the same, for an edit that can end where it began, such as
 * a thickness stepped up and back down.
 */
function applyDesignChange(s: Store, id: string, newDesign: SavedDesign, opts?: WriteOptions) {
    const hist = historyFor(s, id);
    const transient = !!(opts && opts.transient);
    const prev = s.designsRef.current[id];
    if (!transient && prev && prev !== newDesign) {
        hist.past = appendDistinctSnapshot(hist.past, prev, MAX_HISTORY);
        hist.future = [];
    }
    s.setDesigns(d => ({ ...d, [id]: newDesign }));
    // A committed edit always grows `past`; bump so the History window
    // re-renders. (Transient previews don't touch the stacks.)
    if (!transient) s.bumpHistory();
    // A live optimization preview is always dirty vs the last disk save — skip
    // the per-iteration canonical compare and just flag it. The exact compare
    // runs on committed edits, undo, and redo.
    if (transient && !opts?.compareDirty) s.setDirtyDesigns(d => (d[id] ? d : { ...d, [id]: true }));
    else s.recomputeDirty(id, newDesign);
    s.scheduleSessionSave(id);
}

// The snapshot `target` as it becomes the present. Two things in a snapshot are
// not part of the timeline: the name belongs to the file, which a rename has
// already changed, and the material copies are a backup that only grows (the
// present's copy of an id wins, being the later one).
function asPresent(present: SavedDesign | undefined, target: SavedDesign) {
    if (!present) return target;
    const materials = present.materials || target.materials
        ? { ...((target.materials || {}) as MaterialCopies), ...((present.materials || {}) as MaterialCopies) }
        : undefined;
    return { ...target, name: present.name, ...(materials ? { materials } : {}) };
}

// Make `target` the present and leave the stacks as `stacks` describes them.
// Undo, redo and a jump differ only in where they cut the timeline.
function moveHistory(s: Store, id: string, target: SavedDesign, stacks: History) {
    const hist = s.historyRef.current[id]!;
    hist.past   = stacks.past;
    hist.future = stacks.future;
    const present = asPresent(s.designsRef.current[id], target);
    s.setDesigns(d => ({ ...d, [id]: present }));
    s.recomputeDirty(id, present);
    s.bumpHistory();
    s.scheduleSessionSave(id);
}

function undoStep(s: Store, id: string) {
    const h = s.historyRef.current[id];
    if (!h?.past?.length) return;
    const present = s.designsRef.current[id]!;
    moveHistory(s, id, h.past[h.past.length - 1]!, {
        past:   h.past.slice(0, -1),
        future: [present, ...(h.future || [])].slice(0, MAX_HISTORY),
    });
}

function redoStep(s: Store, id: string) {
    const h = s.historyRef.current[id];
    if (!h?.future?.length) return;
    const present = s.designsRef.current[id]!;
    moveHistory(s, id, h.future[0]!, {
        past:   [...(h.past || []), present].slice(-MAX_HISTORY),
        future: h.future.slice(1),
    });
}

// Jump to an arbitrary point in the timeline (History window).
// timeline = [...past, present, ...future];  index 0 = oldest.
function jumpTo(s: Store, id: string, targetIndex: number) {
    const h = s.historyRef.current[id];
    if (!h) return;
    const past    = h.past   || [];
    const future  = h.future || [];
    const timeline = [...past, s.designsRef.current[id]!, ...future];
    const i = Math.max(0, Math.min(timeline.length - 1, targetIndex | 0));
    if (i === past.length) return;
    moveHistory(s, id, timeline[i]!, {
        past:   timeline.slice(0, i),
        future: timeline.slice(i + 1),
    });
}

// Write the working copy of each design named since the last session save. A
// refused write is reported once, and again only after a write went through.
function writeDueEntries(r: SessionRefs) {
    const due = [...r.sessionDueRef.current];
    r.sessionDueRef.current.clear();
    for (const id of due) {
        const entry = sessionEntryFor(r.designsRef.current[id], r.historyRef.current[id], r.diskDesignsRef.current[id]);
        const stored = writeSessionEntry(id, entry);
        if (!entry) continue;
        if (!stored && !r.sessionFullRef.current) r.onSessionFullRef.current?.();
        r.sessionFullRef.current = !stored;
    }
}

// Listen for `type` on the window while mounted.
function useWindowListener(type: string, handler: (event: Event) => void) {
    useEffect(() => {
        window.addEventListener(type, handler);
        return () => window.removeEventListener(type, handler);
    }, [type, handler]);
}

// A catalog change that took materials away: each open design that uses one
// keeps its definition as its own copy, written into its session entry now and
// into its file at its next save. No undo step: the design itself has not
// changed.
function keepRemovedFromEvent(r: CatalogRefs, event: Event) {
    const removed = (event as CustomEvent<{ removed?: MaterialCopies }>).detail?.removed;
    if (!removed) return;
    const { changed } = keepRemovedMaterials(r.designsRef.current, removed);
    if (changed.length === 0) return;
    r.setDesigns(prev => keepRemovedMaterials(prev, removed).designs);
    changed.forEach(id => r.scheduleSessionSave(id));
}

// Catalogs loaded or changed: a copy from another computer's catalog with the
// n,k of the catalog holding its id here takes this catalog's stamp in every
// open design (followedDesigns), so the design follows a later edit of it. No
// undo step: what the design computes is unchanged. The file gets the stamp at
// the next save. Until then each load stamps the copy again, so the session
// keeps it only for a design whose file would no longer follow the catalog
// (followsBeyondFile): one whose followed material has been edited since.
function followCatalogsFromEvent(r: FollowRefs) {
    const followed: { designs: Designs; changed: string[] } = followedDesigns(r.designsRef.current);
    if (followed.changed.length) r.setDesigns(prev => followedDesigns(prev).designs);
    Object.keys(followed.designs)
        .filter(id => followsBeyondFile(followed.designs[id], r.diskDesignsRef.current[id]))
        .forEach(id => r.scheduleSessionSave(id));
}

// Update the working state before scheduling the render. Automation can
// compare and write again in the same batch, before the view catches up.
function useWorkingState<T extends Designs | string | null>(initial: T) {
    const [rendered, render] = useState<T>(initial);
    const current = useRef(rendered);
    const write = useCallback<Dispatch<SetStateAction<T>>>(update => {
        const next = typeof update === 'function' ? update(current.current) : update;
        current.current = next;
        render(next);
    }, []);
    return [rendered, write, current] as const;
}

/**
 * `onSessionFull` is called when the storage refuses a design's working copy,
 * so its unsaved edits will not be there after a restart. It is called once,
 * and again only if a write is refused after one went through.
 */
export function useDesignStore({ onSessionFull }: { onSessionFull?: () => void } = {}) {
    const [designs, setDesigns, designsRef] = useWorkingState<Designs>({});
    const [activeDesignId, setActiveDesignId, activeDesignIdRef] = useWorkingState<string | null>(null);
    const [dirtyDesigns,   setDirtyDesigns]   = useState<Dirty>({});
    // Bumped whenever the past/future stacks change (checkpoint / undo / redo /
    // jump). The History window re-renders off this; the "present" entry moves
    // with `designs` state, so transient previews need no bump.
    const [historyVersion, setHistoryVersion] = useState(0);
    const bumpHistory = useCallback(() => setHistoryVersion(v => (v + 1) % 1e9), []);

    const historyRef      = useRef<Histories>({});   // { [id]: { past: [...], future: [...] } }
    const diskDesignsRef  = useRef<Designs>({});   // last-saved-to-disk snapshot per id (dirty baseline)
    const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null); // debounce for session save
    const sessionWaitRef  = useRef(0);    // when the oldest change not yet written came in
    const sessionDueRef   = useRef(new Set<string>()); // designs changed since the last session save
    const sessionFullRef  = useRef(false);     // the last working copy written was refused
    const onSessionFullRef = useRef(onSessionFull);
    onSessionFullRef.current = onSessionFull;

    const getDesignState = useCallback(() => ({ activeDesignId: activeDesignIdRef.current, designs: designsRef.current }), [activeDesignIdRef, designsRef]);

    // ── Session save (debounced 500 ms) ────────────────────────────────────────
    // Persists the working copy of each design that changed, with its undo/redo
    // history, so unsaved edits and Ctrl+Z / Ctrl+Y survive an app restart. Only
    // the designs named since the last save are written; the others' entries
    // are already current. A design is named again when its file is saved or
    // renamed, since its entry records which file it started from.
    const flushSession = useCallback(() => {
        clearTimeout(sessionTimerRef.current!);
        sessionWaitRef.current = 0;
        writeDueEntries({ sessionDueRef, designsRef, historyRef, diskDesignsRef, sessionFullRef, onSessionFullRef });
    }, [designsRef]);
    const scheduleSessionSave = useCallback((id: string) => {
        if (id) sessionDueRef.current.add(id);
        clearTimeout(sessionTimerRef.current!);
        // Each change restarts the wait, but a stream of them (an optimizer's
        // previews) must not put the write off for good: what is due is written
        // at the latest SESSION_MAX_WAIT_MS after the oldest change came in.
        const now = Date.now();
        if (!sessionWaitRef.current) sessionWaitRef.current = now;
        const wait = Math.min(SESSION_DEBOUNCE_MS, Math.max(0, sessionWaitRef.current + SESSION_MAX_WAIT_MS - now));
        sessionTimerRef.current = setTimeout(flushSession, wait);
    }, [flushSession]);

    // Closing the window, or reloading it, writes what is still due.
    useWindowListener('pagehide', flushSession);
    useWindowListener('beforeunload', flushSession);

    // Designs gone from the project tree leave the store, their history and the
    // session with them; otherwise a deleted design would stay in the session
    // for good.
    const dropDesigns = useCallback((ids: readonly string[] | ReadonlySet<string>) => {
        setDesigns(prev => {
            const next = { ...prev };
            ids.forEach(id => delete next[id]);
            return next;
        });
        ids.forEach(id => {
            delete historyRef.current[id];
            sessionDueRef.current.delete(id);
            writeSessionEntry(id, null);
        });
        bumpHistory();
    }, [bumpHistory, setDesigns]);

    // A material or catalog deleted in the Material Editor stays what the open
    // designs that use it compute with (see keepRemovedFromEvent), and copies
    // matching a catalog take its stamp whenever catalogs load or change (see
    // followCatalogsFromEvent).
    const followCatalogs = useCallback(
        () => followCatalogsFromEvent({ designsRef, diskDesignsRef, setDesigns, scheduleSessionSave }), [designsRef, scheduleSessionSave, setDesigns]);
    const onCatalogsChanged = useCallback((event: Event) => {
        keepRemovedFromEvent({ designsRef, setDesigns, scheduleSessionSave }, event);
        followCatalogs();
    }, [designsRef, scheduleSessionSave, followCatalogs, setDesigns]);
    useWindowListener(CATALOGS_CHANGED, onCatalogsChanged);
    useWindowListener('catalogs-loaded', followCatalogs);

    // Dirty = working design differs (canonically) from the last disk save.
    // Re-evaluated on every change so that undoing back to the saved state
    // correctly clears the ● indicator.
    const recomputeDirty = useCallback((id: string, design: SavedDesign) => {
        setDirtyDesigns(d => updateDirtyDesigns(d, id, design, diskDesignsRef.current[id]));
    }, []);

    const s = useRef<Store>({} as Store);
    s.current = {
        designsRef, historyRef, setDesigns, setDirtyDesigns,
        bumpHistory, scheduleSessionSave, recomputeDirty,
    };

    const handleDesignChange = useCallback(
        (id: string, newDesign: SavedDesign, opts?: WriteOptions) => applyDesignChange(s.current, id, newDesign, opts), []);
    const pushCheckpointFor = useCallback((id?: string | null) => {
        const tid = id ?? activeDesignId;
        if (tid) pushCheckpoint(s.current, tid);
    }, [activeDesignId]);
    const undo = useCallback(() => {
        if (activeDesignId) undoStep(s.current, activeDesignId);
    }, [activeDesignId]);
    const redo = useCallback(() => {
        if (activeDesignId) redoStep(s.current, activeDesignId);
    }, [activeDesignId]);
    const jumpToHistory = useCallback((targetIndex: number) => {
        if (activeDesignId) jumpTo(s.current, activeDesignId, targetIndex);
    }, [activeDesignId]);

    // History view for the active design (consumed by the History window).
    const historyView = React.useMemo(() => {
        const h = activeDesignId ? historyRef.current[activeDesignId] : null;
        const past    = h?.past   || [];
        const future  = h?.future || [];
        const present = activeDesignId ? designs[activeDesignId] : null;
        if (!present && past.length === 0 && future.length === 0) {
            return { entries: [], currentIndex: -1 };
        }
        return { entries: [...past, present, ...future], currentIndex: past.length };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeDesignId, designs, historyVersion]);

    // The selected design becomes the active one; a design the store has never
    // seen starts from the default.
    const activateDesign = useCallback((item: { id: string; name?: string }) => {
        setActiveDesignId(item.id);
        setDesigns(prev => (prev[item.id]
            ? prev
            : { ...prev, [item.id]: makeDefaultDesign(item.name, item.id) }));
    }, [setActiveDesignId, setDesigns]);

    // A design that is shown but never written: it is put in the store and made
    // active without reaching the project tree or the disk.
    const showTransientDesign = useCallback((design: SavedDesign) => {
        setDesigns(prev => ({ ...prev, [design.id]: design }));
        setActiveDesignId(design.id);
    }, [setActiveDesignId, setDesigns]);

    return {
        designs, setDesigns, designsRef, getDesignState,
        activeDesignId, setActiveDesignId, activateDesign, showTransientDesign,
        dirtyDesigns, setDirtyDesigns, diskDesignsRef,
        historyRef, historyView,
        handleDesignChange, pushCheckpoint: pushCheckpointFor,
        undo, redo, jumpToHistory,
        scheduleSessionSave, flushSession, dropDesigns,
    };
}
