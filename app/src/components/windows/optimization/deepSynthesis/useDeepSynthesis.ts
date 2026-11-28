import { useCatSelection, sideKeyFor } from '../synthesisShared/synthesisHelpers.js';
import { usePersistentNumber } from '../../../ui/usePersistentState.js';
import { DEEP_RUN_DEFAULTS } from '../../../../utils/synthesis/deepSynthesis/settings.js';
import { DEEP_CATS_KEY, DEEP_MAX_LAYERS_KEY } from './deepSynthesisSettings.js';
import { useMinThickness } from './useMinThickness.js';
import {
    freshHistory, loadHistory, saveHistory, resetLastRun, clearHistory, restoreRow, restoreBest,
} from './historyActions.js';
import { createRunContext, stopDeepSynthesis, abandonDeepSynthesis } from './runners/lifecycle.js';
import { runDeepSynthesisWorker } from './runners/workerPool.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');
type Context = Parameters<typeof runDeepSynthesisWorker>[0];
type Props = { design: SavedDesign; updateDesign: Context['updateDesign']; checkpoint: () => void; beginOptimization: () => void; endOptimization: () => void; getDesignRevision: NonNullable<Context['getDesignRevision']>; t: typeof en };
type View = { running: boolean; phase: string | null; step: number; round: number; rounds: number; layerCount: number; mf: number | null; mfBest: number | null; rows: Context['hist']['rows']; top: Context['hist']['rows']; trend: Context['hist']['trend']; parts: unknown; startInfo: unknown; statusMsg: string; canReset: boolean };

const { useCallback, useEffect, useMemo, useRef, useState } = React;

const EMPTY_VIEW: View = {
    running: false, phase: null, step: 0, round: 0, rounds: 0, layerCount: 0, mf: null, mfBest: null,
    rows: [], top: [], trend: [], parts: null, startInfo: null, statusMsg: '', canReset: false,
};

// One run context per mount, holding the refs the runners read.
function useRunContext() {
    const [view, setView] = useState(EMPTY_VIEW);
    const publish = useCallback((patch: Record<string, unknown>) => setView(current => ({ ...current, ...patch })), []);
    const holder = useRef<Context | null>(null);
    if (!holder.current) holder.current = { ...createRunContext(publish), hist: freshHistory() } as unknown as Context;
    return { ctx: holder.current, view };
}

// Keep the context on the props and settings of the latest render.
function useSyncedContext(ctx: Context, props: Props, settings: { dMin: number; maxLayers: number; refs: { selectedCatsRef: Context['selectedCatsRef']; excludedMatsRef: Context['excludedMatsRef'] } }) {
    useEffect(() => {
        const { design, updateDesign, checkpoint, getDesignRevision, t } = props;
        Object.assign(ctx, { updateDesign, checkpoint, getDesignRevision, td: t.deepSynthesis, ...settings.refs });
        ctx.designRef.current = design;
        ctx.operandsRef.current = (design?.meritOperands || []) as Context['operandsRef']['current'];
        ctx.cfgRef.current = { dMin: settings.dMin, maxLayers: settings.maxLayers };
    });
    useEffect(() => {
        const design = props.design;
        if (!ctx.runningRef.current) ctx.publish({ layerCount: (design?.[sideKeyFor(design as unknown as Parameters<typeof sideKeyFor>[0])] || []).length });
    }, [props.design]);
}

// A design switch leaves the old design's run and loads the new design's
// history; unmounting leaves the run and keeps the history.
function useDesignLifecycle(ctx: Context, designId: string | null | undefined) {
    const lastId = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if (lastId.current && lastId.current !== designId) abandonDeepSynthesis(ctx, '');
        lastId.current = designId ?? null;
        loadHistory(ctx, lastId.current);
    }, [designId]);
    useEffect(() => () => { abandonDeepSynthesis(ctx, ''); saveHistory(ctx); }, []);
}

function useOptimizingFlag(running: boolean, { beginOptimization, endOptimization }: Props) {
    useEffect(() => {
        if (!running) return undefined;
        beginOptimization();
        return () => endOptimization();
    }, [running, beginOptimization, endOptimization]);
}

// Every history action first leaves a run, since each changes the design.
function useActions(ctx: Context) {
    return useMemo(() => {
        const leaving = <T,>(action: (ctx: Context, arg: T) => void) => (arg?: T) => { abandonDeepSynthesis(ctx, ''); action(ctx, arg as T); };
        return {
            run: () => runDeepSynthesisWorker(ctx),
            stop: () => stopDeepSynthesis(ctx),
            reset: leaving(resetLastRun),
            clearHistory: leaving(clearHistory),
            restore: leaving(restoreRow),
            best: leaving(restoreBest),
        };
    }, [ctx]);
}

export function useDeepSynthesis(props: Props) {
    const { ctx, view } = useRunContext();
    const { dMin, setDMin, maxMNT } = useMinThickness(props.design as unknown as Parameters<typeof useMinThickness>[0], ctx.runningRef);
    const [maxLayers, setMaxLayers] = usePersistentNumber(DEEP_MAX_LAYERS_KEY, DEEP_RUN_DEFAULTS.maxLayers);
    const pool = useCatSelection(DEEP_CATS_KEY, props.design);
    const refs = { selectedCatsRef: pool.selectedCatsRef, excludedMatsRef: pool.excludedMatsRef };
    useSyncedContext(ctx, props, { dMin, maxLayers, refs });
    useDesignLifecycle(ctx, props.design?.id);
    useOptimizingFlag(view.running, props);
    const actions = useActions(ctx);
    return { view, dMin, setDMin, maxMNT, maxLayers, setMaxLayers, pool, actions };
}
