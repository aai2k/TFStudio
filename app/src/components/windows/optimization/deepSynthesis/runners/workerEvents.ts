import type { DeepHeldView, DeepStepView, SynthesisEvent } from '../../../../../backend/index.js';

const merit = (value: number | null) => (Number.isFinite(value) ? value! : Infinity);
export function heldOf(held: DeepHeldView): { layers: DeepHeldView['layers']; mf: number };
export function heldOf(held: DeepHeldView | null): { layers: DeepHeldView['layers']; mf: number } | null;
export function heldOf(held: DeepHeldView | null) { return held ? { layers: held.layers, mf: merit(held.mf) } : null; }

export function eventOf(step: DeepStepView) {
    switch (step.kind) {
    case 'phase': return { type: 'phase' as const, phase: step.phase };
    case 'geStep': return { type: 'geStep' as const, step: step.step, layers: step.layers, mf: merit(step.mf) };
    case 'round': return { type: 'round' as const, round: step.round, incumbent: heldOf(step.incumbent), best: heldOf(step.best), accepted: step.accepted };
    case 'best': return { type: 'best' as const, round: step.round, layers: step.layers, mf: merit(step.mf), destroy: step.destroy, repair: step.repair };
    default: return null;
    }
}

export function resultOf(event: SynthesisEvent) {
    if (event.kind === 'deepFinished') {
        return {
            layers: event.layers, mf: merit(event.merit), stopped: event.end === 'stopped',
            parts: event.parts, start: event.start, search: event.search,
        };
    }
    return null;
}
