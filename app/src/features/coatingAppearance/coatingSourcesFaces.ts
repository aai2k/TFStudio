import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { CoatingSource } from '../coatingChooser/coatingSources.js';
import type { AppearanceOptics, OpticalResponse } from './optics.js';

type PreparedCoatings = { design: SavedDesign; extras: SavedDesign[]; cadSlots: Map<string, number>; missing: boolean };
type Face = { id: string };
export type SourceLookup = (id: string) => CoatingSource | undefined;
export const groundGlassSource = 'ground';

function analyticCoatings(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>): PreparedCoatings {
    const prepared = { design: sample, extras: [], cadSlots: new Map<string, number>(), missing: false };
    const frontId = assignments.front ?? 'front', backId = assignments.back ?? 'back';
    if (frontId === 'front' && backId === 'back') return prepared;
    const front = getSource(frontId === groundGlassSource ? 'bare' : frontId)?.design;
    const back = getSource(backId === groundGlassSource ? 'bare' : backId)?.design;
    if (!front || !back) return { ...prepared, missing: true };
    return { ...prepared, design: {
        ...sample, surfaceMode: 'both_independent', frontLayers: front.frontLayers,
        backLayers: [...back.frontLayers].reverse(), materials: { ...front.materials, ...back.materials },
    } };
}

// The CAD solid sits in one exterior medium. Each distinct recipe is evaluated once,
// even when many B-rep faces use it. Omitted faces use the bare substrate interface.
function cadCoatings(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>, faces: readonly Face[]): PreparedCoatings {
    const design = { ...sample, surfaceMode: 'both_independent', exitMedium: sample.incidentMedium, frontLayers: [], backLayers: [] };
    const extras: SavedDesign[] = [], cadSlots = new Map<string, number>(), sourceSlots = new Map<string, number>();
    let missing = false;
    for (const face of faces) {
        const id = assignments[face.id];
        if (!id || id === 'bare' || id === groundGlassSource) continue;
        const source = getSource(id);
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

export function prepareFaceCoatings(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>, cad: { faces: readonly Face[] } | null) {
    const prepared = cad ? cadCoatings(sample, getSource, assignments, cad.faces) : analyticCoatings(sample, getSource, assignments);
    const faceIds = cad ? cad.faces.map(f => f.id) : ['front', 'back'];
    return { ...prepared, groundFaces: new Set(faceIds.filter(id => assignments[id] === groundGlassSource)) };
}

export function cadFaceOptics(prepared: PreparedCoatings, optics: AppearanceOptics): Record<string, OpticalResponse> {
    return Object.fromEntries(Array.from(prepared.cadSlots, ([id, index]) => [id, optics.extra[index]!]));
}
