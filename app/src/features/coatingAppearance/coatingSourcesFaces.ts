import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { CoatingSource } from '../coatingChooser/coatingSources.js';
import type { AppearanceOptics, OpticalResponse } from './optics.js';

type PreparedCoatings = { design: SavedDesign; extras: SavedDesign[]; faceSlots: Map<string, number>; missing: boolean };
type Face = { id: string };
export type SourceLookup = (id: string) => CoatingSource | undefined;
export const groundGlassSource = 'ground';
export const blackenedSource = 'blackened';
export const analyticFaceIds: readonly string[] = ['front', 'back', 'rim'];
export const defaultExteriorMedium = 'Air';

export function isFaceFinish(id: string) {
    return id === groundGlassSource || id === blackenedSource;
}

// The finite part has one surrounding material. The design's exit medium
// can stand for a semi-infinite substrate in a single-surface calculation.
export function sampleInMedium(design: SavedDesign, exterior: string) {
    return { ...design, incidentMedium: exterior, exitMedium: exterior };
}

// Paths between polished faces stay exact until a ray actually hits the rim.
export function hasGroundPlateFace(ground?: ReadonlySet<string>) {
    return ground?.has('front') || ground?.has('back');
}

function analyticCoatings(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>): SavedDesign | undefined {
    const frontId = assignments.front ?? 'front', backId = assignments.back ?? 'back';
    if (frontId === 'front' && backId === 'back') return sample;
    const front = getSource(isFaceFinish(frontId) ? 'bare' : frontId)?.design;
    const back = getSource(isFaceFinish(backId) ? 'bare' : backId)?.design;
    if (!front || !back) return undefined;
    return {
        ...sample, surfaceMode: 'both_independent', frontLayers: front.frontLayers,
        backLayers: [...back.frontLayers].reverse(), materials: { ...front.materials, ...back.materials },
    };
}

// The rim and STEP faces share the sample's incident medium. A recipe used
// on several faces needs just one pair of inside and outside evaluations.
function additionalFaces(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>, ids: readonly string[]) {
    const extras: SavedDesign[] = [], faceSlots = new Map<string, number>(), sourceSlots = new Map<string, number>();
    let missing = false;
    for (const face of ids) {
        const id = assignments[face];
        if (!id || id === 'bare' || isFaceFinish(id)) continue;
        const source = getSource(id);
        if (!source) { missing = true; continue; }
        let index = sourceSlots.get(id);
        if (index === undefined) {
            index = extras.length;
            sourceSlots.set(id, index);
            extras.push({ ...source.design, incidentMedium: sample.incidentMedium });
        }
        faceSlots.set(face, index);
    }
    return { extras, faceSlots, missing };
}

export function prepareFaceCoatings(sample: SavedDesign, getSource: SourceLookup, assignments: Record<string, string>, cad: { faces: readonly Face[] } | null) {
    const faceIds = cad ? cad.faces.map(f => f.id) : analyticFaceIds;
    const design = cad
        ? { ...sample, surfaceMode: 'both_independent', exitMedium: sample.incidentMedium, frontLayers: [], backLayers: [] }
        : analyticCoatings(sample, getSource, assignments);
    const extra = additionalFaces(sample, getSource, assignments, cad ? faceIds : ['rim']);
    const groundFaces = new Set(faceIds.filter(id => assignments[id] === groundGlassSource));
    const blackenedFaces = new Set(faceIds.filter(id => assignments[id] === blackenedSource));
    return { ...extra, design: design ?? sample, missing: !design || extra.missing, groundFaces, blackenedFaces };
}

export function assignedFaceOptics(prepared: PreparedCoatings, optics: AppearanceOptics): Record<string, OpticalResponse> {
    return Object.fromEntries(Array.from(prepared.faceSlots, ([id, index]) => [id, optics.extra[index]!]));
}
