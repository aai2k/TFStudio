/**
 * Per-window session state — controls that outlive a remount.
 *
 * Moving a window between groups or screens can remount its UI. Session-backed
 * controls retain the ranges, modes and toggles selected in that window copy.
 *
 * A store created here lives at module scope, so it outlives any number of
 * remounts.
 *
 * One slot per open copy
 * ----------------------
 * The same tool can be open more than once, as two tabs or as a docked window
 * and a torn-off one, and comparing two quantities at once is the reason to open
 * it twice. Each open copy therefore reads and writes a slot of its own:
 * switching one GD/GDD window to GDD leaves the other on GD.
 *
 * A copy is identified by the tab it is drawn in, which the docking layout puts
 * in context around the window (`WindowCopyProvider`). A mount with no copy
 * around it, such as App-level state or a modal, gets a single slot shared by
 * every such mount. A copy is dropped when its window is closed
 * (`releaseWindowCopy`); tab ids are not reused, so nothing could reach it
 * again.
 *
 * `copies: 'shared'` puts every mount on that one slot, for state two different
 * windows are meant to agree on rather than each holding their own. One store
 * needs it: the Monitor Worksheet's chip plan, which the Process Simulator runs
 * and the Report prints.
 *
 * Reading another window's values is not that, and does not need it. That goes
 * through `peek` and `watch`, which are shown the copy the user changed last and
 * the values the window would open with when none of it is open. Spectrum
 * Exchange, the Material Editor and the Coating Library read Optical
 * Evaluation's evaluation grid that way, and it stays per copy.
 *
 * Saved defaults
 * --------------
 * A store that declares an `id` and a `savable` key list can start from values
 * the user saved rather than from the shipped ones. The saved values are read
 * from the preferences file at startup and handed to `applySavedWindowDefaults`;
 * `savable` is what the window's Save button writes back, so results,
 * work-in-progress and anything `onDesignChange` reseeds are left out of it.
 * Everything else in a store is session-only and a restart starts it from the
 * shipped value. Save and Restore act on the copy whose button was pressed, and
 * a copy opened afterwards starts from the saved values.
 *
 * Two kinds of state belong in a store: the user's control values, and results
 * that came from an explicit run and would otherwise have to be recomputed by
 * hand. Results an effect recomputes on mount do not belong here, and neither
 * does transient UI state (hover, open menus, input buffers, progress flags),
 * which is meant to reset.
 *
 * Design scoping
 * --------------
 * `scope: 'design'` keeps one slot per design id, so switching designs and
 * coming back restores what that design had. `scope: 'shared'` (the default)
 * keeps a single slot for all designs. Either way the slots belong to one copy.
 *
 * Either way, values whose meaning depends on the design must not carry across
 * a design change. `onDesignChange(design, current)` returns a patch applied
 * when the design id changes: use it to reseed those keys from the new design
 * and to drop stale results. Display preferences left out of the patch are
 * preserved, which is the rule the windows are expected to follow.
 *
 * `normalize(state)` runs on every read and write and enforces invariants
 * between keys — combinations that are unreachable through the UI but could be
 * produced by a patch that sets one key without the other.
 *
 * Defaults a store cannot build
 * -----------------------------
 * Some defaults depend on values the store never sees, such as the evaluation
 * mode or the configured palette. Those keys start `null` here and the window
 * substitutes a default while the stored value is still empty. Memoise that
 * substitution: an unmemoised fallback allocates a new object on every render,
 * which invalidates every memo and effect keyed on it, and loops outright where
 * one of them sets state.
 */

import type * as ReactTypes from 'react';

export type CopyId = string | number | null | undefined;
type Design = { id?: string | number | null } | null | undefined;
type Listener = () => void;
type CopyKey = string | number | symbol;
type SlotKey = string | number | symbol | null;
type Copy<S> = { slots: Map<SlotKey, S>; lastDesignId: string | number | null | undefined; touched: boolean; subscribers: Set<Listener> };
type Options<S, D extends Design> = {
    scope?: 'shared' | 'design';
    copies?: 'separate' | 'shared';
    onDesignChange?: (design: D, current: S) => Partial<S> | null;
    normalize?: (state: S) => S;
    id?: string | null;
    savable?: (keyof S)[];
};
type Store<S extends object, D extends Design> = ReturnType<typeof createWindowSession<S, D>>;
type RegisteredStore = {
    rebase: (values: Record<string, unknown>, options?: { force?: boolean; copyId?: CopyId }) => void;
    dropCopy: (copyId: CopyId) => void;
    peek: (design: Design, copyId?: CopyId) => Record<string, unknown>;
    savableValues: (design: Design, copyId?: CopyId) => Record<string, unknown>;
};
type SetField<S> = <K extends keyof S>(key: K, value: S[K] | ((previous: S[K]) => S[K])) => void;
declare const React: typeof ReactTypes;

const identity = <S,>(state: S): S => state;
const noPatch = () => null;
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

// Whether two sets of stored values hold the same things. A store's values are
// shallow-copied on the way out, so an untouched key keeps its reference and
// comparing one level deep is enough.
const sameValues = <S extends object>(a: S, b: S) => {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => a[key as keyof S] === b[key as keyof S]);
};

// The slot a mount with no copy around it uses, and the one every mount of a
// `copies: 'shared'` store uses.
const NO_COPY = Symbol('no copy');

// ── What a store holds for one open copy ─────────────────────────────────────
//
// A slot per design, the design that slot was last read for, whether the user
// has changed anything in this copy, and the mounts to tell when it is written.

const newCopy = <S,>(): Copy<S> => ({
    slots: new Map(), lastDesignId: undefined, touched: false, subscribers: new Set(),
});

/** A copy for an outside reader to fall back to when the one it was shown closes. */
function lastOpenKey<S>(copies: Map<CopyKey, Copy<S>>): CopyKey {
    let last: CopyKey = NO_COPY;
    for (const key of copies.keys()) last = key;
    return last;
}

/** Empty every copy, leaving the mounts subscribed to them in place. */
function clearCopies<S>(copies: Map<CopyKey, Copy<S>>) {
    for (const copy of copies.values()) {
        copy.slots.clear();
        copy.lastDesignId = undefined;
        copy.touched = false;
    }
}

/** Drop one slot in every copy. */
function dropSlot<S>(copies: Map<CopyKey, Copy<S>>, slot: SlotKey) {
    for (const copy of copies.values()) copy.slots.delete(slot);
}

/**
 * Forget a design the user has closed: its slot in every copy, and the marker
 * that would otherwise stop `onDesignChange` reseeding if that design is opened
 * again.
 */
function forgetDesign<S>(copies: Map<CopyKey, Copy<S>>, designId: string | number) {
    dropSlot(copies, designId);
    for (const copy of copies.values()) {
        if (copy.lastDesignId === designId) copy.lastDesignId = undefined;
    }
}

/** Merge `patch` into every slot of one copy. */
function patchSlots<S extends object>(copy: Copy<S>, patch: Partial<S>, normalize: (state: S) => S) {
    for (const [key, state] of copy.slots) {
        copy.slots.set(key, normalize({ ...state, ...patch }));
    }
}

/** The keys a window saves as its defaults, taken out of `state`. */
function pickSavable<S extends object>(savable: (keyof S)[], state: Partial<S>): Partial<S> {
    const out: Partial<S> = {};
    for (const key of savable) {
        if (Object.prototype.hasOwnProperty.call(state, key)) out[key] = state[key];
    }
    return out;
}

// A saved value that is a plain object is merged over the shipped one rather
// than replacing it, so a file written before a release added a field to that
// object does not leave the field undefined.
function adoptSavable<S extends object>(savable: (keyof S)[], shipped: S, values: Partial<S>): Partial<S> {
    const out = pickSavable(savable, values);
    for (const [key, value] of Object.entries(out) as [keyof S, S[keyof S]][]) {
        if (isPlainObject(value) && isPlainObject(shipped[key])) {
            out[key] = { ...shipped[key], ...value } as S[keyof S];
        }
    }
    return out;
}

// Stores that declared an id, so the saved defaults for a window can be applied
// to it and its current values collected when the user saves. A window may
// register more than one store, which is why the value is a list.
const registered = new Map<string, RegisteredStore[]>();
// Every store, id or not, so the slots of a closed copy can be dropped.
const allStores = new Set<RegisteredStore>();
const releaseCopyResources = new Set<(copyId: string | number) => void>();
const listeners = new Set<Listener>();

function onDesignEvicted(forget: (id: string | number) => void) {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    window.addEventListener('tfstudio:design-evict', event => {
        const id = (event as CustomEvent<{ id?: string | number }>).detail?.id;
        if (id != null) forget(id);
    });
}

/** Keep a window's work across remounts and notify it when a design or the window closes. */
export function createWindowCopyResource<T extends object>(
    create: (copyId: CopyId) => T,
    dispose?: (resource: T) => void,
    evictDesign?: (resource: T, designId: string | number) => void,
) {
    const copies = new Map<CopyKey, T>();
    if (evictDesign) onDesignEvicted(id => copies.forEach(resource => evictDesign(resource, id)));
    releaseCopyResources.add(copyId => {
        const resource = copies.get(copyId);
        copies.delete(copyId);
        if (resource) dispose?.(resource);
    });
    return (copyId: CopyId): T => {
        const key = copyId ?? NO_COPY;
        let resource = copies.get(key);
        if (!resource) {
            resource = create(copyId);
            copies.set(key, resource);
        }
        return resource;
    };
}

/** Run `fn` whenever the saved defaults are applied, so open windows re-read. */
export function onSavedWindowDefaults(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/** Stores registered under one window id. */
export function windowSessionStores(windowId: string) {
    return registered.get(windowId) || [];
}

/**
 * Forget what one copy was holding, for a window the user has closed.
 *
 * The layout preserves the ids of copies it keeps open. Dropping an id ends its
 * work and clears its controls.
 */
export function releaseWindowCopy(copyId: CopyId) {
    if (copyId == null) return;
    for (const release of releaseCopyResources) release(copyId);
    for (const store of allStores) store.dropCopy(copyId);
}

/**
 * Adopt the saved defaults for every registered window.
 *
 * @param {object} block  windowId → { key: value }, as held in the preferences
 *                        file. A window missing from it goes back to shipped.
 */
export function applySavedWindowDefaults(block: Record<string, Record<string, unknown>> | null | undefined) {
    for (const [windowId, stores] of registered) {
        for (const store of stores) store.rebase(block?.[windowId] || {});
    }
    for (const fn of listeners) fn();
}

/**
 * Put one window's stores back to `values`, overriding what the user has set in
 * the window itself.
 *
 * `applySavedWindowDefaults` deliberately leaves a store the user has already
 * used alone: a value configured in Settings is what the window opens with at
 * the next launch, not something that reaches back into a window in use.
 * Restore is the exception, because it is pressed inside the window it applies
 * to and has to be visible there. It reaches the copy it was pressed in and no
 * other, for the same reason: a second copy of the window is a separate view
 * and must not snap back under the user.
 */
export function resetWindowSessions(windowId: string, values: Record<string, unknown> | null | undefined, copyId?: CopyId) {
    for (const store of windowSessionStores(windowId)) {
        store.rebase(values || {}, { force: true, copyId });
    }
    for (const fn of listeners) fn();
}

/**
 * Create a session store for one window.
 *
 * @param {object} defaults           Initial values. Every key the window keeps
 *                                    across a remount must appear here.
 * @param {object} [options]
 * @param {'shared'|'design'} [options.scope]
 *        `'design'` keeps one slot per design id; `'shared'` keeps one slot for
 *        all designs. Default `'shared'`.
 * @param {'separate'|'shared'} [options.copies]
 *        `'separate'` gives every open copy of the window its own values;
 *        `'shared'` puts every mount on one slot, for state two windows are
 *        meant to agree on. Default `'separate'`.
 * @param {(design: object, current: object) => (object|null)} [options.onDesignChange]
 *        Patch applied when the design id changes. Return `null` to keep the
 *        current values.
 * @param {(state: object) => object} [options.normalize]
 *        Invariant applied on every read and write.
 * @param {string} [options.id]
 *        Window id this store belongs to. Required for saved defaults.
 * @param {string[]} [options.savable]
 *        Keys the window's Save button writes to the preferences file.
 * @returns {{read: Function, peek: Function, write: Function, reset: Function}}
 */
export function createWindowSession<S extends object, D extends Design = Design>(defaults: S, options: Options<S, D> = {}) {
    const {
        scope = 'shared', copies = 'separate', onDesignChange = noPatch,
        normalize = identity, id = null, savable = [],
    } = options;
    // What the release ships with, kept apart from `base` so Restore has
    // something to go back to after saved defaults have been adopted.
    const shipped = Object.freeze({ ...defaults });
    let base: S = shipped;
    // A design-scoped store keys its slots by design id; a shared store keeps
    // everything in one slot, so the key is constant.
    const SHARED_KEY = Symbol('shared');

    const openCopies = new Map<CopyKey, Copy<S>>();
    // The copy a reader outside the window is shown: the one last written, which
    // with a single copy open is that one. Only a write moves it, so a second
    // window merely being opened does not take the reader off the first.
    let lastCopy: CopyKey = NO_COPY;
    // Mounts of another window watching this store, told after every write
    // whichever copy it landed in: the Report follows the Monte-Carlo run and
    // the chip plan as they are produced.
    const watchers = new Set<Listener>();

    const copyKey = (copyId?: CopyId): CopyKey => (copies === 'shared' || copyId == null ? NO_COPY : copyId);
    const slotKey = (design: D): SlotKey => (scope === 'design' ? (design?.id ?? null) : SHARED_KEY);

    function copyFor(copyId?: CopyId): Copy<S> {
        const key = copyKey(copyId);
        if (!openCopies.has(key)) openCopies.set(key, newCopy<S>());
        return openCopies.get(key)!;
    }

    function slotFor(copy: Copy<S>, design: D) {
        const key = slotKey(design);
        if (!copy.slots.has(key)) copy.slots.set(key, normalize({ ...base }));
        return key;
    }

    /**
     * Current values for `design` in `copyId`, applying `onDesignChange` the
     * first time that copy sees a new design id. Returns a copy: callers hold it
     * in React state and must not mutate the store.
     */
    function read(design: D, copyId?: CopyId): S {
        const copy = copyFor(copyId);
        const key = slotFor(copy, design);
        const designId = design?.id ?? null;
        if (designId !== copy.lastDesignId) {
            copy.lastDesignId = designId;
            const patch = onDesignChange(design, copy.slots.get(key)!);
            if (patch) copy.slots.set(key, normalize({ ...copy.slots.get(key)!, ...patch }));
        }
        return { ...copy.slots.get(key)! };
    }

    /**
     * What `read` would return, for a reader other than the window itself:
     * nothing is stored, no slot is created and the design the window last read
     * stays as it was, so the window's own reseeding is undisturbed.
     *
     * Called without a copy argument at all, by a reader in another window, it
     * is shown the copy the user changed last, or the values a window would open
     * with if none is open. Passing `null` is not that: it names the slot a mount
     * outside the layout reads, which is what the hook does.
     */
    function peek(design: D, copyId?: CopyId): S {
        const copy = openCopies.get(arguments.length < 2 ? lastCopy : copyKey(copyId));
        const current = copy?.slots.get(slotKey(design)) || normalize({ ...base });
        const patch = (design?.id ?? null) !== copy?.lastDesignId ? onDesignChange(design, current) : null;
        return patch ? normalize({ ...current, ...patch }) : { ...current };
    }

    /** Existing values for this design across open copies, most recently written copy first. */
    function valuesForCopies<K extends keyof S>(design: D, field: K): S[K][] {
        const key = slotKey(design);
        const values: S[K][] = [];
        for (const copy of openCopies.values()) {
            const state = copy.slots.get(key);
            if (state) values.push(state[field]);
        }
        return values.reverse();
    }

    /**
     * Told after every write to `copyId`: the window's other mounts, and the
     * mounts of a window that shares the store outright.
     */
    function subscribe(fn: Listener, copyId?: CopyId): () => void {
        const { subscribers } = copyFor(copyId);
        subscribers.add(fn);
        return () => subscribers.delete(fn);
    }

    /** Told after every write to any copy, for a window watching another's store. */
    function watch(fn: Listener): () => void {
        watchers.add(fn);
        return () => watchers.delete(fn);
    }

    /** Merge `patch` into `copyId`'s slot for `design` and return the new values. */
    function write(design: D, patch: Partial<S>, copyId?: CopyId): S {
        const copy = copyFor(copyId);
        const slot = slotFor(copy, design);
        lastCopy = copyKey(copyId);
        openCopies.delete(lastCopy);
        openCopies.set(lastCopy, copy);
        copy.touched = true;
        copy.slots.set(slot, normalize({ ...copy.slots.get(slot)!, ...patch }));
        for (const fn of copy.subscribers) fn();
        for (const fn of watchers) fn();
        return { ...copy.slots.get(slot)! };
    }

    /** The values a Save would write: this store's savable keys, as one copy shows them. */
    function savableValues(design: D, copyId?: CopyId) {
        return pickSavable(savable, read(design, copyId));
    }

    /**
     * Start from `values` instead of the shipped defaults.
     *
     * Existing slots are patched rather than cleared, so a result already on
     * screen and the keys `onDesignChange` seeded from the design survive.
     * `force` is for Restore, which has to reach a copy the user has changed;
     * it names that copy, and leaves the window's other copies alone. No copy
     * named, whether left out or `null`, reaches every copy: a Restore pressed
     * in a window drawn outside the layout has to do something.
     */
    function rebase(values: Partial<S>, { force = false, copyId }: { force?: boolean; copyId?: CopyId } = {}) {
        base = Object.freeze(normalize({ ...shipped, ...adoptSavable(savable, shipped, values || {}) }));
        const patch = pickSavable(savable, base);
        const only = copyId == null ? null : copyKey(copyId);
        const reaches = (key: CopyKey, copy: Copy<S>) =>
            (only === null || key === only) && (force || !copy.touched);
        for (const [key, copy] of openCopies) {
            if (reaches(key, copy)) patchSlots(copy, patch, normalize);
        }
    }

    // Closing a design drops its slot, so a design-scoped store does not hold a
    // result for every design opened during the session.
    if (scope === 'design') onDesignEvicted(id => forgetDesign(openCopies, id));

    /**
     * Drop stored values, for `design` in every copy or for everything.
     *
     * The copies themselves stay, emptied: a mount subscribes to the copy it
     * belongs to, and dropping the record would leave every open window holding
     * a subscription nothing writes to.
     */
    function reset(design?: D): S {
        if (arguments.length === 0) {
            clearCopies(openCopies);
            return { ...base };
        }
        // The slot alone. `lastDesignId` is left as it is, so a design still on
        // screen is not reseeded from underneath the window showing it.
        dropSlot(openCopies, slotKey(design as D));
        return read(design as D);
    }

    /** Forget a closed window's copy, and take any reader off it. */
    function dropCopy(copyId: CopyId) {
        const key = copyKey(copyId);
        if (key === NO_COPY) return;
        if (!openCopies.delete(key)) return;
        if (lastCopy === key) lastCopy = lastOpenKey(openCopies);
        for (const fn of watchers) fn();
    }

    const store = {
        read, peek, write, reset, subscribe, watch, valuesForCopies, id, savableKeys: savable,
        savableValues, rebase, dropCopy,
    };
    const registeredStore = store as unknown as RegisteredStore;
    allStores.add(registeredStore);
    if (id) registered.set(id, [...windowSessionStores(id), registeredStore]);
    return store;
}

// The open copy a mount belongs to. Created on first use rather than at module
// load, so a store definition stays importable from a plain Node test with no
// React present.
let copyContext: ReactTypes.Context<CopyId> | null = null;
function windowCopyContext() {
    if (!copyContext) copyContext = React.createContext<CopyId>(null);
    return copyContext;
}

/** Draw a window as one open copy, identified by the tab it is drawn in. */
export function WindowCopyProvider({ copyId = null, children }: { copyId?: CopyId; children?: ReactTypes.ReactNode }) {
    return React.createElement(windowCopyContext().Provider, { value: copyId }, children);
}

/** Which open copy the calling component belongs to, or `null` outside the layout. */
export function useWindowCopy() {
    return React.useContext(windowCopyContext());
}

/**
 * Bind a store to a component, so its controls survive a remount.
 *
 * Returns `[state, setField, patch]`. `setField(key, value)` takes a value or an
 * updater, matching `useState`; `patch(object)` sets several keys at once, for
 * changes that must land together to keep an invariant.
 */
export function useWindowSession<S extends object, D extends Design>(store: Store<S, D>, design: D) {
    // Read off the global inside the hook rather than at module load, so a store
    // definition stays importable from a plain Node test with no React present.
    const { useCallback, useEffect, useState } = React;
    const copyId = useWindowCopy();
    const [state, setState] = useState(() => store.read(design, copyId));

    // The store is written here, at the call, and never from inside a setState
    // updater. React runs an updater during the render pass, and a write tells
    // every other mount of the store to re-read: from an updater that lands as
    // one component setting state on another mid-render, which React refuses.
    // Current values come from the store rather than from React state, which is
    // both what they are merged into and the fresher of the two.
    const patch = useCallback((next: Partial<S> | ((state: S) => Partial<S>)) => {
        setState(store.write(
            design, typeof next === 'function' ? next(store.peek(design, copyId)) : next, copyId));
    }, [store, design, copyId]);

    const setField: SetField<S> = useCallback((key, value) => {
        const next = typeof value === 'function' ? (value as (previous: S[typeof key]) => S[typeof key])(store.peek(design, copyId)[key]) : value;
        setState(store.write(design, { [key]: next } as unknown as Partial<S>, copyId));
    }, [store, design, copyId]);

    // Re-reads on a design change so `onDesignChange` reseeds the design-dependent
    // keys. Keyed on the id rather than the object: a design edit keeps the
    // controls as they are, only selecting a different design reseeds them.
    useEffect(() => {
        setState(store.read(design, copyId));
    }, [store, design?.id, copyId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Another mount of the same copy wrote to it: re-read, so a window and its
    // panels never disagree.
    useEffect(
        () => store.subscribe(() => setState(store.read(design, copyId)), copyId),
        [store, design?.id, copyId], // eslint-disable-line react-hooks/exhaustive-deps
    );

    // Saving or restoring the window's defaults rebases the store underneath an
    // open window, and the preferences file arrives shortly after startup.
    useEffect(
        () => onSavedWindowDefaults(() => setState(store.read(design, copyId))),
        [store, design?.id, copyId], // eslint-disable-line react-hooks/exhaustive-deps
    );

    return [state, setField, patch] as const;
}

/**
 * Two stores bound as one, for a window whose values are partly design-scoped
 * and partly not.
 *
 * A window that holds both, an opened file that belongs to one design and a
 * divider position that belongs to no design, cannot use one store for the
 * two: `scope` is a property of the store, so scoping the file per design
 * would reset the divider with it. The caller keeps the single `[state,
 * setField]` shape, reads see both stores merged, and a write goes to whichever
 * one declares the key.
 */
export function useSplitWindowSession<A extends object, B extends object, D extends Design>(designStore: Store<A, D>, viewStore: Store<B, D>, design: D) {
    const { useCallback, useMemo } = React;
    const [designState, setDesignField] = useWindowSession(designStore, design);
    const [viewState, setViewField] = useWindowSession(viewStore, design);
    const state = useMemo(() => ({ ...designState, ...viewState }), [designState, viewState]);
    const setField: SetField<A & B> = useCallback((key, value) => {
        const set = Object.prototype.hasOwnProperty.call(viewState, key) ? setViewField : setDesignField;
        (set as unknown as SetField<A & B>)(key, value);
    }, [viewState, setViewField, setDesignField]);
    return [state, setField] as const;
}

/**
 * Follow another window's store, read-only.
 *
 * Returns what the copy the user changed last holds, or the values that window
 * would open with when none of it is open. Watched rather than subscribed to,
 * because the window being followed can be open more than once and the reader
 * has no copy of its own to belong to.
 *
 * Peeked rather than read, so following a window cannot move it off the design
 * it last showed or reseed what it holds for one.
 */
export function useWatchedSession<S extends object, D extends Design>(store: Store<S, D>, design: D) {
    const { useEffect, useState } = React;
    const [state, setState] = useState(() => store.peek(design));

    useEffect(() => {
        // `peek` hands back a fresh object every time, so setting it unguarded
        // would re-render on mount and on every write to a key this reader does
        // not show. Only a changed value gets through.
        const sync = () => setState((prev: S) => {
            const next = store.peek(design);
            return sameValues(prev, next) ? prev : next;
        });
        // Once before subscribing, for a write that landed between the render
        // that seeded the state and this effect.
        sync();
        return store.watch(sync);
    // Keyed on the design id rather than the object, matching useWindowSession:
    // a design edit leaves the values alone and only selecting a different
    // design reseeds them, so re-subscribing per edit would be churn.
    }, [store, design?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    return state;
}
