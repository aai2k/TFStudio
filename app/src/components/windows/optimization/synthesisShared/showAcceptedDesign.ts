// After Stop, the design a synthesis window shows, and the readouts beside it,
// are the last the run accepted, the ones the next Run press goes on from
// (baseDesignRef). A worker's in-flight candidate is only ever a transient
// preview and is not kept.

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { activeRunNum, type Run } from './runBlocks.js';
import { embedDesignMaterials, savedMaterialIds } from '../../../../utils/materials/designMaterials.js';
import { optimizedLayerCount, type sideKeyFor } from './synthesisMath.js';
import { historySnapshot } from '../../../../state/candidateLayers.js';
import { useDesign } from '../../../../state/DesignContext.js';
import type { SavedDesign, SavedLayer, SavedMaterial } from '../../../../utils/io/newDesign.js';
type Layer = { material?: string; thickness?: number };
type Design = { surfaceMode?: NonNullable<Parameters<typeof sideKeyFor>[0]>['surfaceMode']; frontLayers?: Layer[]; backLayers?: Layer[]; [key: string]: unknown };
type Row = { frontSnap?: Layer[]; backSnap?: Layer[]; mf?: number | null; omf?: number | null; layerCount?: number | null };

export type PreviewContext = {
    designRef: { current: SavedDesign };
    baseDesignRef: { current: SavedDesign | null };
    updateDesignRef: { current: ReturnType<typeof useDesign>['updateDesign'] };
    abortRef: { current: AbortController | null };
};

type LiveContext = PreviewContext & {
    setMf: (value: number) => void;
    setOmf: (value: number) => void;
    setLayerCount: (value: number) => void;
};
type Stacks = { frontLayers?: SavedLayer[] | null; backLayers?: SavedLayer[] | null };

type Live = Stacks & { mf?: number | null; omf?: number | null };
const LIVE_EVERY_MS = 90;

export function showLive(ctx: LiveContext, live: Live, clock: { last: number }) {
    const now = Date.now();
    if (now - clock.last < LIVE_EVERY_MS) return;
    clock.last = now;
    if (live.mf != null) ctx.setMf(live.mf);
    if (live.omf != null) ctx.setOmf(live.omf);
    if (!live.frontLayers && !live.backLayers) return;
    showCandidate(ctx, live);
    ctx.setLayerCount(optimizedLayerCount(ctx.designRef.current, live));
}

function layerPatch({ frontLayers, backLayers }: Stacks) {
    const patch: Partial<SavedDesign> = {};
    if (frontLayers) patch.frontLayers = JSON.parse(JSON.stringify(frontLayers));
    if (backLayers) patch.backLayers = JSON.parse(JSON.stringify(backLayers));
    return patch;
}

// An accepted stack becomes the starting point for the next Run.
export function acceptDesign(ctx: PreviewContext, layers: Stacks) {
    const patch = layerPatch(layers);
    ctx.updateDesignRef.current(patch, { transient: true });
    ctx.baseDesignRef.current = { ...(ctx.baseDesignRef.current || ctx.designRef.current), ...patch };
}

// Keep the updater bound to the preview's design. Each new candidate replaces
// the previous rollback, and a later accepted stack or edit supersedes it.
export function showCandidate(ctx: PreviewContext, layers: Stacks) {
    const signal = ctx.abortRef.current?.signal;
    if (!ctx.baseDesignRef.current || !signal || signal.aborted) return;
    const update = ctx.updateDesignRef.current;
    const preview = update(layerPatch(layers), { transient: true, candidate: true });
    if (!preview) return;
    // Another window may have accepted layers since this run started.
    const { frontLayers, backLayers } = historySnapshot(preview);
    signal.onabort = () => update({ frontLayers, backLayers },
        { transient: true, compareDirty: true, ifCurrentLayers: preview });
}

const sameLayers = (a: Layer[] = [], b: Layer[] = []) =>
    a.length === b.length && a.every((layer, i) => layer.material === b[i]!.material && layer.thickness === b[i]!.thickness);

// The last history row whose design is `frontLayers` with `backLayers`, or null.
export function lastRowOf<T extends Row>(rows: T[], frontLayers: Layer[] | undefined,
    backLayers: Layer[] | undefined, matches: (row: T) => boolean = () => true) {
    for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i]!;
        if (sameLayers(row.frontSnap, frontLayers) && sameLayers(row.backSnap, backLayers) && matches(row)) return row;
    }
    return null;
}

type HistoryRow = Row & { genNum: number; inputs?: Record<string, unknown> };
type History = { rowsRef: RefObject<HistoryRow[]> };

// The worker keeps the catalog it started with. Share those material records
// across rows, retaining only the ones each design actually uses.
function launchMaterials(launch: SavedDesign, { frontLayers, backLayers }: Stacks) {
    const records: Record<string, SavedMaterial> = {};
    for (const id of savedMaterialIds({ ...launch, frontLayers, backLayers })) {
        const record = launch.materials?.[id];
        if (record) records[id] = record;
    }
    return records;
}

function scoreInputs(design: Design | SavedDesign) {
    const { frontLayers, backLayers, name, notes, materials = {}, ...inputs } = design;
    return { ...inputs, materials };
}

export function scoredRow<T extends Row>({ launchRef, runsRef }: {
    launchRef: RefObject<SavedDesign | null>; runsRef: RefObject<Run<SavedLayer>[]>;
}, row: T) {
    const launch = launchRef.current!;
    const materials = launchMaterials(launch, { frontLayers: row.frontSnap ?? [], backLayers: row.backSnap ?? [] });
    const inputs = scoreInputs({ ...launch, materials });
    return { ...row, inputs, runNum: activeRunNum(runsRef.current) };
}

function currentRow(rows: HistoryRow[], design: Design | SavedDesign) {
    let inputs: Record<string, unknown> | undefined;
    return lastRowOf(rows, design.frontLayers, design.backLayers, row =>
        !!row.inputs && sameInputs(row.inputs, inputs ??= scoreInputs(embedDesignMaterials(design))));
}

function sameCoatings(base: SavedDesign | null, design: SavedDesign) {
    return base && sameLayers(base.frontLayers, design.frontLayers) && sameLayers(base.backLayers, design.backLayers);
}

type Readout = History & {
    running: boolean;
    mf: number | null;
    omf: number | null;
    baseDesignRef: RefObject<SavedDesign | null>;
    setMf: (value: number | null) => void;
    setOmf: (value: number | null) => void;
    setGeneration?: (value: number) => void;
    statusMsg: string;
    setStatusMsg: (value: string) => void;
};

// Compare the active coating only after a catalog change. A final answer
// can have a score and completion text without a history row.
function useLaunchMaterials(design: SavedDesign, { running, baseDesignRef, mf, omf, setMf, setOmf, setStatusMsg }: Readout) {
    const launchRef = useRef<SavedDesign | null>(null);
    const { catalogRevision } = useDesign();
    const idleCatalog = useRef(catalogRevision);
    useLayoutEffect(() => {
        const launch = launchRef.current;
        const changed = idleCatalog.current !== catalogRevision;
        if (!running) {
            idleCatalog.current = catalogRevision;
            launchRef.current = null;
        }
        if (!changed || !launch || launch.id !== design.id || (mf == null && omf == null)) return;
        const displayed = running ? design : baseDesignRef.current ?? design;
        if (sameInputs(launchMaterials(launch, displayed), embedDesignMaterials(displayed).materials ?? {})) return;
        setMf(null);
        setOmf(null);
        if (!running) setStatusMsg('');
    }, [catalogRevision, running, design, mf, omf]);
    return launchRef;
}

// A Restore changes the layers just like an edit. A historical score is valid
// only if both stacks and the rest of the design still match that run.
export function useHistoryReadout(design: SavedDesign, revision: number, readout: Readout) {
    const launchRef = useLaunchMaterials(design, readout);
    const { running, baseDesignRef, rowsRef, setMf, setOmf, setGeneration, statusMsg, setStatusMsg } = readout;
    const previousStatus = useRef(statusMsg);
    const previous = useRef<{ id: string; revision: number } | null>(null);
    useEffect(() => {
        const prior = previous.current;
        previous.current = { id: design.id, revision };
        // A manual edit during a run cancels it in a layout effect. Leave
        // that edit's readout to useStopOnEdit even after the run is gone.
        if (running && prior?.id === design.id) return;
        const transient = prior?.id === design.id && prior.revision === revision;
        const accepted = historySnapshot(design);
        const shown = currentRow(rowsRef.current, accepted);
        // A final answer can supply its own merit without adding a row. A
        // different optimizer can also replace the stacks without an edit.
        if (transient && !shown && sameCoatings(baseDesignRef.current, accepted)
            && !lastRowOf(rowsRef.current, accepted.frontLayers, accepted.backLayers)) return;
        setMf(shown?.mf ?? null);
        setOmf(shown?.omf ?? null);
        setGeneration?.(shown?.genNum ?? 0);
        // An edit invalidates the previous completion message. Reset writes
        // a new status alongside its layers, which should stay visible.
        if (!shown && statusMsg && statusMsg === previousStatus.current) setStatusMsg('');
    }, [design, revision]);
    useEffect(() => { previousStatus.current = statusMsg; }, [statusMsg]);
    return launchRef;
}

function sameInputs(a: Record<string, unknown>, b: Record<string, unknown>) {
    return Object.keys(a).length === Object.keys(b).length &&
        Object.keys(a).every(key => a[key] === b[key] || JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

/**
 * `rowsRef` holds the window's history rows, which outlive a run: Restore, or
 * an edit, can leave the run starting from a design none of them describes.
 * The readout is that of the last row whose design is the one shown (its MF,
 * OMF and layer count); with none, MF and OMF are empty and the layer count is
 * that of the design.
 */
export function showAcceptedDesign({ baseDesignRef, rowsRef, setMf, setOmf, setLayerCount }: History & {
    baseDesignRef: { current: Design | null };
    setMf: (value: number | null) => void; setOmf: (value: number | null) => void; setLayerCount: (value: number) => void;
}, countLayers: (design: Design) => number = optimizedLayerCount) {
    const base = baseDesignRef.current;
    if (!base) return;
    const last = currentRow(rowsRef.current, base);
    setMf(last?.mf ?? null);
    setOmf(last?.omf ?? null);
    setLayerCount(last?.layerCount ?? countLayers(base));
}
