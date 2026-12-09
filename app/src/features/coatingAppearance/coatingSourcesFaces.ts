import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { CoatingSource } from './coatingSources.js';
import type { AppearanceOptics, OpticalResponse } from './optics.js';

type PreparedCoatings = { design: SavedDesign; extras: SavedDesign[]; cadSlots: Map<string, number>; missing: boolean };
type Face = { id: string };

function analyticCoatings(sample: SavedDesign, byId: Map<string, CoatingSource>, assignments: Record<string, string>): PreparedCoatings {
    const prepared = { design: sample, extras: [], cadSlots: new Map<string, number>(), missing: false };
    const frontId = assignments.front ?? 'front', backId = assignments.back ?? 'back';
    if (frontId === 'front' && backId === 'back') return prepared;
    const front = byId.get(frontId)?.design, back = byId.get(backId)?.design;
    if (!front || !back) return { ...prepared, missing: true };
    return { ...prepared, design: {
        ...sample, surfaceMode: 'both_independent', frontLayers: front.frontLayers,
        backLayers: [...back.frontLayers].reverse(), materials: { ...front.materials, ...back.materials },
    } };
}

// The CAD solid sits in one exterior medium. Each distinct recipe is evaluated once,
// even when many B-rep faces use it. Omitted faces use the bare substrate interface.
function cadCoatings(sample: SavedDesign, byId: Map<string, CoatingSource>, assignments: Record<string, string>, faces: readonly Face[]): PreparedCoatings {
    const design = { ...sample, surfaceMode: 'both_independent', exitMedium: sample.incidentMedium, frontLayers: [], backLayers: [] };
    const extras: SavedDesign[] = [], cadSlots = new Map<string, number>(), sourceSlots = new Map<string, number>();
    let missing = false;
    for (const face of faces) {
        const id = assignments[face.id];
        if (!id || id === 'bare') continue;
        const source = byId.get(id);
        if (!source) { missing = true; continue; }
        let index = sourceSlots.get(id);
        if (index === undefined) {
            index = extras.length;
            sourceSlots.set(id, index);
            extras.push({ ...source.design, incidentMedium: sample.incidentMedium });
        }
        cadSlots.set(face.id, index);
    }
    return { design, extras, cadSlots, missing };
}

export function prepareFaceCoatings(sample: SavedDesign, sources: readonly CoatingSource[], assignments: Record<string, string>, cad: { faces: readonly Face[] } | null) {
    const byId = new Map(sources.map(source => [source.id, source]));
    return cad ? cadCoatings(sample, byId, assignments, cad.faces) : analyticCoatings(sample, byId, assignments);
}

export function cadFaceOptics(prepared: PreparedCoatings, optics: AppearanceOptics): Record<string, OpticalResponse> {
    return Object.fromEntries(Array.from(prepared.cadSlots, ([id, index]) => [id, optics.extra[index]!]));
}
