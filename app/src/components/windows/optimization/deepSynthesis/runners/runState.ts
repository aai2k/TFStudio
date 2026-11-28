import { randomSeed } from '../../../../../utils/physics/errorAnalysis/mcConfig.js';
import { getThreadCount } from '../../../../../utils/synthesis/synthesisConfig.js';
import {
    isBlank, isConstant, isConstraint, isDmfs, isManufacturability,
} from '../../../../../utils/physics/optimizer.js';
import { thicknessLimits } from '../../../../../utils/synthesis/thicknessLimits.js';
import { getPoolMaterials } from '../../synthesisShared/catalogPool.js';
import { activeBaseline, openRunBlock } from '../../synthesisShared/runBlocks.js';
import { activeSide, synthesisRows } from '../../synthesisShared/synthesisMath.js';
import { reconcileWithEdits } from '../historyActions.js';
import type { SavedDesign } from '../../../../../utils/io/newDesign.js';
import type { History, HistoryContext } from '../historyActions.js';

type Operand = Parameters<typeof synthesisRows>[1][number] & { target: number };
type SynthesisDesign = NonNullable<Parameters<typeof activeSide>[0]>;
export type RunHistory = History;
export type RunContext = HistoryContext & { cfgRef: { current: { dMin: number; maxLayers: number } }; selectedCatsRef: { current: Set<string> }; excludedMatsRef: { current: Set<string> }; operandsRef: { current: Operand[] }; runIdRef: { current: number }; checkpoint?: () => void; td: HistoryContext['td'] & { blocked: Record<'locked' | 'noPool' | 'noOperands', string> } };

// The window's settings as a run takes them: the pool, the floor and the layer cap.
function settingsOf(ctx: RunContext, curDes: SavedDesign) {
    const cfg = ctx.cfgRef.current;
    return {
        pool: getPoolMaterials(ctx.selectedCatsRef.current, { excluded: ctx.excludedMatsRef.current, design: curDes }),
        dMin: cfg.dMin, maxLayers: cfg.maxLayers, threads: getThreadCount(),
    };
}

// A row the optical merit counts: enabled, weighted, and not a thickness row, a comment, a marker or
// a constant.
function countsOptically(op: Operand) {
    if (!op.enabled || !((op.weight as number) > 0)) return false;
    return !isManufacturability(op.type) && !isBlank(op.type) && !isDmfs(op.type) && !isConstant(op.type);
}

// Why a run cannot start, as the key of the window's text, or null: a locked layer on the side the
// run works on (the moves delete and melt any layer), an empty pool, or no optical row to design for.
function blockedReason(design: SavedDesign, pool: { id: string }[], rows: Operand[]) {
    const key = activeSide(design as unknown as SynthesisDesign) === 'back' ? 'backLayers' : 'frontLayers';
    if ((design[key] || []).some(layer => layer.locked)) return 'locked';
    if (pool.length === 0) return 'noPool';
    return rows.filter(op => !isConstraint(op.type)).some(countsOptically) ? null : 'noOperands';
}

// Open a run block for this press unless one is still open from a Stop. The block records the design
// the press started from, which Reset restores.
// JS: src/components/windows/optimization/deepSynthesis/runners/runState.js
export function openBlock(ctx: RunContext, S: { curDes: SavedDesign }) {
    const hist = ctx.hist;
    if (hist.runOpen) return;
    ctx.checkpoint?.();
    hist.runs = openRunBlock(hist.runs, ctx.designRef.current);
    Object.assign(hist, { savedDesign: activeBaseline(hist.runs), baseDesign: S.curDes, genCount: 0, runOpen: true });
    ctx.publish({ canReset: true });
}

const lastOf = <T>(list: T[]) => list[list.length - 1];

// Everything a run needs, or null when it cannot start (the status says why). The run block is
// opened once the run has started (runWorker.js).
export function createRunState(ctx: RunContext) {
    reconcileWithEdits(ctx);
    const curDes = ctx.hist.baseDesign || ctx.designRef.current;
    if (!curDes) return null;
    const settings = settingsOf(ctx, curDes);
    const synthesisDesign = curDes as unknown as SynthesisDesign;
    const rows = synthesisRows(synthesisDesign, ctx.operandsRef.current) as Operand[];
    const failed = blockedReason(curDes, settings.pool, rows);
    if (failed) {
        ctx.publish({ statusMsg: ctx.td.blocked[failed] });
        return null;
    }
    const { dMin, dMax } = thicknessLimits(curDes as unknown as Parameters<typeof thicknessLimits>[0], rows, settings);
    const side = activeSide(synthesisDesign);
    const layerKey = side === 'back' ? 'backLayers' : 'frontLayers';
    return {
        cfg: { maxLayers: settings.maxLayers, dMin, dMax },
        curDes, rows, pool: settings.pool, seed: randomSeed(), threads: settings.threads,
        side, layerKey, surfaceMode: curDes.surfaceMode || 'front_only',
        runId: ++ctx.runIdRef.current,
        runT0: performance.now() - (lastOf(ctx.hist.rows)?.tMs || 0),
        trendX: lastOf(ctx.hist.trend)?.iter ?? 0,
        parts: null, phase: null, steps: 0,
        bestMf: Infinity, bestLayers: null,
    };
}
