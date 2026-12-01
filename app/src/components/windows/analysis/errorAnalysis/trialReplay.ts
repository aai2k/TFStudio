import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type { MonteCarloTrial } from './monteCarloTypes.js';

type ThicknessDeltas = Partial<Pick<MonteCarloTrial, 'dThkF' | 'dThkB'>>;

function replaySide(current: SavedLayer[], nominal: SavedLayer[], deltas: number[] | null | undefined) {
    if (current.length !== nominal.length || (deltas && deltas.length !== nominal.length)) return null;
    const recorded = new Map(nominal.map((layer, index) => [layer.id, {
        material: layer.material, thickness: Math.max(0, (layer.thickness ?? 0) + (deltas?.[index] ?? 0)),
    }]));
    const replayed: SavedLayer[] = [];
    for (const layer of current) {
        const held = recorded.get(layer.id);
        if (!layer.id || !held || held.material !== layer.material) return null;
        recorded.delete(layer.id);
        replayed.push(held.thickness === layer.thickness ? layer : { ...layer, thickness: held.thickness });
    }
    return replayed;
}

/** Restore the trial's absolute thicknesses on the layers the run measured. */
export function trialThicknessPatch(current: SavedDesign, nominal: SavedDesign, trial: ThicknessDeltas): Partial<SavedDesign> | null {
    if (current.id !== nominal.id) return null;
    const front = replaySide(current.frontLayers, nominal.frontLayers, trial.dThkF);
    const back = replaySide(current.backLayers, nominal.backLayers, trial.dThkB);
    if (!front || !back) return null;
    const patch: Partial<SavedDesign> = {};
    if (front.some((layer, i) => layer !== current.frontLayers[i])) patch.frontLayers = front;
    if (back.some((layer, i) => layer !== current.backLayers[i])) patch.backLayers = back;
    if (current.surfaceMode === 'symmetric' && back.some((layer, i) => layer.thickness !== front[front.length - 1 - i]?.thickness)) {
        // The editor mirrors symmetric stacks on writes. A trial can draw different errors for its two faces.
        patch.surfaceMode = 'both_independent';
    }
    return patch;
}
