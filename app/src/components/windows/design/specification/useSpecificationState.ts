import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Dispatch, SetStateAction, RefObject } from 'react';
declare const React: typeof import('react');
type Qualifier = ReturnType<typeof makeQualifier> & { side?: string; env?: string | null; locked?: unknown };
type Design = SavedDesign & { qualifiers?: Qualifier[] | null };
type Writer = (rows: Qualifier[]) => void;
type Select = Dispatch<SetStateAction<string | null>>;
type Container = RefObject<HTMLDivElement | null>;
type Context = { qualifiers: Qualifier[]; writeQualifiers: Writer; setSelectedId: Select; containerRef: Container };
type Patch = Partial<Qualifier>;
type Update = (patch: Record<string, unknown>) => void;
import {
    makeQualifier, aggregateVerdict, qualifiersToMFOperands, startingSide,
} from '../../../../utils/synthesis/qualifiers.js';
import { applyPreset } from '../../../../utils/synthesis/qualifierPresets.js';
import { rowInEnvironment } from '../../../../utils/environments/environments.js';
import { useTableShortcuts } from '../../../../hooks/useTableShortcuts.js';
import { specificationSession } from './sessionState.js';
import { useSpecificationResults } from './useSpecificationResults.js';
import { useWindowSession } from '../../windowSession.js';

const { useCallback, useMemo, useRef } = React;
const NO_QUALIFIERS: Qualifier[] = [];

export function addQualifierTo(qualifiers: Qualifier[], writeQualifiers: Writer, setSelectedId: Select, kind: string | null | undefined, design: Design) {
    const k = kind || 'T_AVG';
    const q = makeQualifier({ kind: k, ...startingSide(k, design, undefined) });
    writeQualifiers([...qualifiers, q]);
    setSelectedId(q.id);
}

export function updateQualifierIn(qualifiers: Qualifier[], writeQualifiers: Writer, id: string, patch: Patch, design: Design) {
    writeQualifiers(qualifiers.map(q => q.id === id ? { ...q, ...startingSide(patch.kind as string, design, q.side), ...patch } : q));
}

// The check of id `id` judged in environment `env` alone, or, with `env`
// null, in every environment.
export function setQualifierEnvIn(qualifiers: Qualifier[], writeQualifiers: Writer, id: string, env: string | null) {
    writeQualifiers(qualifiers.map(q => (q.id === id ? rowInEnvironment(q, env) : q)));
}

function removeQualifierFrom(qualifiers: Qualifier[], writeQualifiers: Writer, setSelectedId: Select, id: string) {
    writeQualifiers(qualifiers.filter(q => q.id !== id));
    setSelectedId(prev => prev === id ? null : prev);
}

// Splice a fresh row at a specific index. `source` (if given) gives every
// field but its id and label, so the new row is a near copy: only its target
// and label still need editing.
export function insertQualifierInto({ qualifiers, writeQualifiers, setSelectedId, containerRef }: Context, insertIdx: number, source?: Qualifier | null) {
    const { id: _id, label: _label, ...seed } = source || { kind: 'T_AVG' };
    const q = makeQualifier(seed);
    const pos = Math.max(0, Math.min(insertIdx, qualifiers.length));
    const next = [...qualifiers.slice(0, pos), q, ...qualifiers.slice(pos)];
    writeQualifiers(next);
    setSelectedId(q.id);
    containerRef.current?.focus();
    return q.id;
}

// Duplicate by id — each clone placed immediately AFTER its source. Used
// by Ctrl+D shortcut. The toolbar Add/Apply paths are independent.
function duplicateQualifierIn(qualifiers: Qualifier[], writeQualifiers: Writer, setSelectedId: Select, containerRef: Container, id: string) {
    const idx = qualifiers.findIndex(q => q.id === id);
    if (idx < 0) return;
    const src = qualifiers[idx]!;
    const { id: _omit, ...rest } = src;
    const clone = makeQualifier(rest);
    const next = [...qualifiers.slice(0, idx + 1), clone, ...qualifiers.slice(idx + 1)];
    writeQualifiers(next);
    setSelectedId(clone.id);
    containerRef.current?.focus();
}

function buildShortcutHandlers({ qualifiers, insertQualifierAt, removeQualifier, duplicateQualifier, setSelectedId }: { qualifiers: Qualifier[]; insertQualifierAt: (index: number, source?: Qualifier | null) => string; removeQualifier: (id: string) => void; duplicateQualifier: (id: string) => void; setSelectedId: Select }) {
    return {
        onInsertAbove: (i: number) => {
            const src = i >= 0 ? qualifiers[i] : null;
            insertQualifierAt(i >= 0 ? i : qualifiers.length, src);
        },
        onInsertBelow: (i: number) => {
            const src = i >= 0 ? qualifiers[i] : null;
            insertQualifierAt(i >= 0 ? i + 1 : qualifiers.length, src);
        },
        onDelete: (i: number) => {
            if (i < 0 || i >= qualifiers.length) return;
            const victim = qualifiers[i]!;
            removeQualifier(victim.id);
            const newLen = qualifiers.length - 1;
            if (newLen <= 0) return;
            const newIdx = Math.min(i, newLen - 1);
            const remaining = qualifiers.filter((_, k) => k !== i);
            if (remaining[newIdx]) setSelectedId(remaining[newIdx]!.id);
        },
        onDuplicate: (i: number) => {
            if (i >= 0 && qualifiers[i]) duplicateQualifier(qualifiers[i]!.id);
        },
    };
}

function generateMFFrom(qualifiers: Qualifier[], design: Design, updateDesign: Update, checkpoint?: (() => void) | null) {
    if (typeof checkpoint === 'function') checkpoint();
    const ops = qualifiersToMFOperands(qualifiers as Parameters<typeof qualifiersToMFOperands>[0], { design });
    updateDesign({ meritOperands: ops });
}

function applyBuiltinPresetTo(qualifiers: Qualifier[], writeQualifiers: Writer, checkpoint: (() => void) | null | undefined, presetId: string, mode: string) {
    const items = applyPreset(presetId);
    if (items.length === 0) return;
    if (typeof checkpoint === 'function') checkpoint();
    if (mode === 'append')   writeQualifiers([...qualifiers, ...items]);
    else                     writeQualifiers(items);   // replace
}

export function useSpecificationState({ design, updateDesign, checkpoint }: { design: Design; updateDesign: Update; checkpoint?: (() => void) | null }) {
    // Source of truth: design.qualifiers (persisted in .tfs).
    const qualifiers = design?.qualifiers ?? NO_QUALIFIERS;

    const results = useSpecificationResults(qualifiers);

    const verdict = useMemo(() => aggregateVerdict(results), [results]);

    // ── Mutations ────────────────────────────────────────────────────────────
    const writeQualifiers = useCallback((next: Qualifier[]) => {
        updateDesign({ qualifiers: next });
    }, [updateDesign]);

    // ── Selection (used by Ins/Del/Ctrl+D keyboard shortcuts) ────────────────
    const [session, setSessionField] = useWindowSession(specificationSession, design);
    const selectedId = session.selectedId;
    const setSelectedId: Select = value => setSessionField('selectedId', value);
    const containerRef = useRef<HTMLDivElement>(null);
    const selectAndFocus = useCallback((id: string) => {
        setSelectedId(id);
        containerRef.current?.focus();
    }, []);

    const addQualifier = useCallback((kind: string | null | undefined) =>
        addQualifierTo(qualifiers, writeQualifiers, setSelectedId, kind, design),
    [qualifiers, writeQualifiers, design]);

    const updateQualifier = useCallback((id: string, patch: Patch) =>
        updateQualifierIn(qualifiers, writeQualifiers, id, patch, design),
    [qualifiers, writeQualifiers, design]);

    const removeQualifier = useCallback((id: string) =>
        removeQualifierFrom(qualifiers, writeQualifiers, setSelectedId, id),
    [qualifiers, writeQualifiers]);

    const setQualifierEnv = useCallback((id: string, env: string | null) =>
        setQualifierEnvIn(qualifiers, writeQualifiers, id, env),
    [qualifiers, writeQualifiers]);

    const insertQualifierAt = useCallback((insertIdx: number, source?: Qualifier | null) =>
        insertQualifierInto({ qualifiers, writeQualifiers, setSelectedId, containerRef }, insertIdx, source),
    [qualifiers, writeQualifiers]);

    const duplicateQualifier = useCallback((id: string) =>
        duplicateQualifierIn(qualifiers, writeQualifiers, setSelectedId, containerRef, id),
    [qualifiers, writeQualifiers]);

    // ── Wire keyboard shortcuts ──────────────────────────────────────────────
    const selectedIdx = selectedId ? qualifiers.findIndex(q => q.id === selectedId) : -1;
    const { onKeyDown: qualifierKeyDown } = useTableShortcuts({
        focusIdx: selectedIdx,
        rows: qualifiers,
        isLocked: () => false,
        ...buildShortcutHandlers({ qualifiers, insertQualifierAt, removeQualifier, duplicateQualifier, setSelectedId }),
    });

    const generateMF = useCallback(() =>
        generateMFFrom(qualifiers, design, updateDesign, checkpoint),
    [qualifiers, design, updateDesign, checkpoint]);

    // ── Built-in preset library ──────────────────────────────────────────────
    const onApplyBuiltinPreset = useCallback((presetId: string, mode: string) =>
        applyBuiltinPresetTo(qualifiers, writeQualifiers, checkpoint, presetId, mode),
    [qualifiers, writeQualifiers, checkpoint]);

    return {
        qualifiers, results, verdict,
        selectedId, containerRef, selectAndFocus,
        addQualifier, updateQualifier, removeQualifier, duplicateQualifier, setQualifierEnv,
        writeQualifiers, qualifierKeyDown, generateMF, onApplyBuiltinPreset,
    };
}
