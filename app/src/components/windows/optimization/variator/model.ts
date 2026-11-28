import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import type { Baseline, SliderSession } from './sessionState.js';
type Deltas = Record<string, number>;
type Params = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; theta?: number };

export function resolveMat(design: SavedDesign, id: string) {
    return designMaterialLookup(design)(id);
}

export function matLabel(mat: { name?: string; id?: string } | null | undefined) {
    if (!mat) return '—';
    return mat.name || mat.id || '?';
}

/** The thicknesses a Variator session measures its sliders from, by layer id. */
export function captureVariatorBaseline(design: SavedDesign) {
    return {
        baseFront: (design.frontLayers || []).map(l => ({ id: l.id, thickness: l.thickness })),
        baseBack: (design.backLayers || []).map(l => ({ id: l.id, thickness: l.thickness })),
        baseSubstrateMm: design.substrate?.thickness ?? 1.0,
    };
}

export function buildBaseMaps(baseline: Baseline | null, design: SavedDesign) {
    const baseFrontById = new Map((baseline?.baseFront || []).map(l => [l.id, l.thickness]));
    const baseBackById  = new Map((baseline?.baseBack  || []).map(l => [l.id, l.thickness]));
    const baseSubMm = baseline?.baseSubstrateMm ?? (design.substrate?.thickness ?? 1.0);
    return { baseFrontById, baseBackById, baseSubMm };
}

function hasNonzeroDelta(deltas: Deltas) {
    return Object.values(deltas).some(x => Math.abs(x) > 1e-9);
}

export function computeAnyVaried(dThkFront: Deltas, dThkBack: Deltas, dSubMm: number, dN: Deltas, dK: Deltas) {
    return [dThkFront, dThkBack, dN, dK].some(hasNonzeroDelta) || Math.abs(dSubMm) > 1e-9;
}

// Unique-by-material-id list for the n/k offset sliders — one row per
// material actually used somewhere in the stack (front, back, incident,
// substrate, exit).
export function collectUniqueMaterials(design: SavedDesign) {
    const resolveMaterial = designMaterialLookup(design);
    const ids = new Set<string>();
    const out: { id: string; mat: { id?: string; name?: string } | null }[] = [];
    const collect = (id?: string | null) => {
        if (!id || ids.has(id)) return;
        ids.add(id);
        out.push({ id, mat: resolveMaterial(id) });
    };
    (design.frontLayers || []).forEach(l => collect(l.material));
    (design.backLayers  || []).forEach(l => collect(l.material));
    collect(design.incidentMedium);
    collect(design.substrate?.material);
    collect(design.exitMedium);
    return out;
}

// One side's layers with each at its baseline thickness plus its slider,
// stopping at zero. A layer the baseline does not know keeps its thickness.
// `changed` is false when every layer already stands there.
function variedLayers(layers: SavedLayer[], base: Baseline['baseFront'], deltas: Deltas) {
    const baseById = new Map(base.map(l => [l.id, l.thickness]));
    let changed = false;
    const next = layers.map(l => {
        const from = baseById.has(l.id) ? baseById.get(l.id) : l.thickness;
        const thickness = Math.max(0, from! + (deltas[l.id!] || 0));
        if (thickness === l.thickness) return l;
        changed = true;
        return { ...l, thickness };
    });
    return { next, changed };
}

/**
 * Whether the back coating has sliders of its own. In symmetric mode it is the
 * front's mirror, rebuilt from the front on every write, so it follows the
 * front sliders and cannot be moved on its own.
 */
export function backIsVaried(design: SavedDesign) {
    return design.surfaceMode !== 'symmetric';
}

/**
 * The design patch that puts the sliders' thicknesses on `design`, or null when
 * the design already has them or there is no baseline yet.
 */
export function buildThicknessPatch(design: SavedDesign, baseline: Baseline | null, nextDF: Deltas, nextDB: Deltas, nextDSubMm: number) {
    if (!baseline?.baseFront) return null;
    const front = variedLayers(design.frontLayers || [], baseline.baseFront, nextDF);
    const back = backIsVaried(design)
        ? variedLayers(design.backLayers || [], baseline.baseBack, nextDB)
        : { changed: false };
    const nextSubMm = Math.max(0, (baseline.baseSubstrateMm ?? 1.0) + (nextDSubMm || 0));
    const patch: Partial<SavedDesign> = {};
    if (front.changed) patch.frontLayers = front.next;
    if (back.changed) patch.backLayers = (back as { next: SavedLayer[] }).next;
    if (design.substrate?.thickness !== nextSubMm) {
        patch.substrate = { ...design.substrate, thickness: nextSubMm } as NonNullable<SavedDesign['substrate']>;
    }
    return Object.keys(patch).length ? patch : null;
}

function sameLayerIds(layers: SavedLayer[], base: Baseline['baseFront']) {
    const ids = new Set(base.map(l => l.id));
    return layers.length === base.length && layers.every(l => ids.has(l.id));
}

/**
 * Whether `design` holds the thicknesses the session's sliders put there: the
 * same layers as its baseline, each at its baseline plus its slider. An undo,
 * an edit in another window or a design loaded over this one makes it false,
 * and the session then starts again from the design as it is.
 */
export function designFollowsSession(design: SavedDesign, session: SliderSession) {
    const baseline = session?.baseline;
    if (!baseline?.baseFront) return false;
    const backMatches = !backIsVaried(design) || sameLayerIds(design.backLayers || [], baseline.baseBack);
    return backMatches && sameLayerIds(design.frontLayers || [], baseline.baseFront)
        && !buildThicknessPatch(design, baseline, session.dThkFront, session.dThkBack, session.dSubMm);
}

// Shifts below this change nothing, as in the JavaScript app's wrapMaterial.
const NEGLIGIBLE = 1e-12;

/**
 * The two designs the preview spectrum is computed from, written as designs the backend
 * evaluates. The perturbed one has the design's thicknesses, with each material the n and k
 * offsets of its sliders moved by: a shifted material is a definition of the design that shifts
 * another (`shiftOf`, `dn`, `dk`), which the backend's material resolution reads. The baseline
 * one has the thicknesses the session's sliders are measured from, and the materials as they
 * are, so the dotted curve stays put whichever slider moves.
 */
export function variatorDesigns({ design, dN, dK, baseline }: { design: SavedDesign; dN: Deltas; dK: Deltas; baseline: Baseline | null }) {
    const { baseFrontById, baseBackById, baseSubMm } = buildBaseMaps(baseline, design);
    const known = embedDesignMaterials(design);
    const shifted: Record<string, { id: string; shiftOf: string; dn: number; dk: number }> = {};
    const wrap = (id?: string | null) => {
        const dn = dN[id!] || 0, dk = dK[id!] || 0;
        if (!id || (Math.abs(dn) < NEGLIGIBLE && Math.abs(dk) < NEGLIGIBLE)) return id;
        const named = `__variator:${id}`;
        shifted[named] = { id: named, shiftOf: id, dn, dk };
        return named;
    };
    const layers = (list: SavedLayer[]) => (list || []).map(layer => ({ ...layer, material: wrap(layer.material) }));
    const perturbed = {
        ...known,
        incidentMedium: wrap(design.incidentMedium),
        exitMedium: wrap(design.exitMedium),
        substrate: { ...design.substrate, material: wrap(design.substrate?.material) },
        frontLayers: layers(design.frontLayers),
        backLayers: layers(design.backLayers),
    };
    if (Object.keys(shifted).length) perturbed.materials = { ...known.materials, ...shifted };
    const onBaseline = (list: SavedLayer[], byId: Map<string | null | undefined, number | undefined>) => (list || []).map(layer => ({
        ...layer, thickness: byId.has(layer.id) ? byId.get(layer.id) : layer.thickness,
    }));
    const unvaried = {
        ...known,
        frontLayers: onBaseline(design.frontLayers, baseFrontById),
        backLayers: onBaseline(design.backLayers, baseBackById),
        substrate: { ...design.substrate, thickness: baseSubMm },
    };
    return { perturbed, unvaried };
}

/** The backend's request for the preview spectrum: both arms over the plot's wavelengths. */
export function variatorRequest({ design, params, evalMode, dN, dK, baseline }: { design: SavedDesign; params: Params; evalMode: string; dN: Deltas; dK: Deltas; baseline: Baseline | null }) {
    const { perturbed, unvaried } = variatorDesigns({ design, dN, dK, baseline });
    return {
        designs: [perturbed, unvaried],
        evalModes: [evalMode, evalMode],
        params: {
            lambdaStart: params.lambdaStart, lambdaEnd: params.lambdaEnd, lambdaStep: params.lambdaStep,
            thetas: [params.theta ?? 0],
        },
    };
}

/** The preview spectrum from the backend's answer: the varied T and R, and those of the baseline. */
export function variatorSpectrum(answer: [{ lambda: number[]; series: { T: number[]; R: number[]; A: number[] }[] }, { series: { T: number[]; R: number[]; A: number[] }[] }]) {
    const [varied, base] = answer;
    const at = (arm: { series: { T: number[]; R: number[]; A: number[] }[] }) => arm.series[0]!;
    return {
        lambda: varied.lambda, T: at(varied).T, R: at(varied).R, A: at(varied).A,
        Tbase: at(base).T, Rbase: at(base).R,
    };
}
