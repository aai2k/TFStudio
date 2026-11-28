// What the window does with the engine's events (run.onEvent): new best
// designs become rows, GE steps and search rounds trend points, and phases the
// status message.

import { recordBest, pushTrend } from './record.js';
import type { DeepLayerView } from '../../../../../backend/index.js';
import type { RecordContext, RecordState } from './record.js';

type Held = { layers: DeepLayerView[]; mf: number };
type State = RecordState & { run: { best: Held | null }; phase: string | null; steps: number };
type Context = RecordContext & { td: RecordContext['td'] & { phaseStatus: Record<string, string> } };
type Event = { type: 'phase'; phase: string } | { type: 'geStep'; layers: DeepLayerView[]; mf: number } | { type: 'round'; round: number; incumbent: Held; best: Held } | { type: 'best'; layers: DeepLayerView[]; mf: number; destroy: string; repair: string };

// A phase change: the design the phase before left as the run's best (for the
// search phase, the start's result) is recorded under that phase's name.
function onPhase(ctx: Context, S: State, { phase }: Extract<Event, { type: 'phase' }>) {
    const best = S.run.best;
    if (best) recordBest(ctx, S, { layers: best.layers, mf: best.mf, kind: S.phase ?? phase });
    S.phase = phase;
    ctx.publish({ phase, statusMsg: ctx.td.phaseStatus[phase] });
}

function onGeStep(ctx: Context, S: State, { layers, mf }: Extract<Event, { type: 'geStep' }>) {
    S.steps += 1;
    recordBest(ctx, S, { layers, mf, kind: 'ge' });
    pushTrend(ctx, S, { cur: mf, best: Math.min(S.bestMf, mf) });
    ctx.publish({ step: S.steps, mf, layerCount: layers.length });
}

function onRound(ctx: Context, S: State, { round, incumbent, best }: Extract<Event, { type: 'round' }>) {
    pushTrend(ctx, S, { cur: incumbent.mf, best: Math.min(S.bestMf, best.mf) });
    ctx.publish({ round, mf: incumbent.mf, layerCount: incumbent.layers.length });
}

function onBest(ctx: Context, S: State, { layers, mf, destroy, repair }: Extract<Event, { type: 'best' }>) {
    recordBest(ctx, S, { layers, mf, kind: 'search', move: { destroy, repair } });
}

export function handleEvent(ctx: Context, S: State, event: Event | null | undefined) {
    switch (event?.type) {
    case 'phase': return onPhase(ctx, S, event);
    case 'geStep': return onGeStep(ctx, S, event);
    case 'round': return onRound(ctx, S, event);
    case 'best': return onBest(ctx, S, event);
    }
}
