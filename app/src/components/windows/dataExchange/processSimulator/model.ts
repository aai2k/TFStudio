import { getMaterial } from '../../../../utils/materials/materialDatabase.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import { CHAMBER_MEDIUM_ID } from '../../../../utils/monitoring/chamberMedium.ts';
import { chipsInRunOrder } from '../../../../utils/monitoring/monoSim.ts';
type Layer = { id?: string | null; material?: string; thickness?: number };
type Design = { frontLayers?: Layer[]; backLayers?: Layer[]; substrate?: { material?: string; thickness?: number } };
type Chips = { chipByStep: number[]; witnessRatio: number; chipMaterial?: string | null };
type DepositionLayer = { materialId: string; thickness: number };

// One side's layers in deposition order, the empty ones dropped. Each keeps
// its step over the whole side, so a chip plan indexed by step still applies
// after the drop, and carries the thickness the piece being read receives.
function resolveLayers(layers: Layer[], resolveMaterial: (id: string) => object, { chipByStep = null, witnessRatio = 1 }: { chipByStep?: number[] | null; witnessRatio?: number } = {}) {
    return layers
        .map((layer, step) => ({ layer, step }))
        .filter(({ layer }) => layer && (layer.thickness as number) > 0)
        .map(({ layer, step }, index) => ({
            id: `${layer.id || index}-${layer.material}`,
            step,
            materialId: layer.material as string,
            partThickness: layer.thickness as number,
            thickness: (layer.thickness as number) * witnessRatio,
            matObj: resolveMaterial(layer.material as string),
            chip: chipByStep ? (chipByStep[step] ?? 1) : null,
        }));
}

/**
 * The run as the exporter models it: the active side in deposition order, the
 * other side, and the media the spectrum is read through.
 *
 * The part or the witness chip sits in the chamber, so the spectrum the
 * monitor sees has air on both sides of it whatever media the design is
 * embedded in.
 *
 * With `chips` the run is split over witness chips: each layer carries its
 * chip number and the thickness the witness receives, the substrate is the
 * chip glass, and `chips` lists the chips in the order they enter the run with
 * the deposition indices on each.
 *
 * @param {object|null} chips  { chipByStep, chipMaterial, witnessRatio } for a
 *                             witness-chip run, null for the part
 */
export function buildDepositionModel(design: Design | null | undefined, activeSide: string, chips: Chips | null = null) {
    if (!design) {
        return {
            activeDep: [], otherDep: [], materials: [], chips: null,
            incidentMat: getMaterial('Air'), substrateId: null, substrateMat: getMaterial('BK7'),
            exitMat: getMaterial('Air'), substrateThk: 1.0,
        };
    }
    const resolveMaterial = designMaterialLookup(design);
    // Front layers are stored outermost-to-substrate; back layers are stored
    // substrate-to-exit. Deposition order is substrate-side first on both sides.
    const frontDep = [...(design.frontLayers || [])].reverse();
    const backDep = (design.backLayers || []).slice();
    const active = activeSide === 'front' ? frontDep : backDep;
    const other = activeSide === 'front' ? backDep : frontDep;
    const activeDep = resolveLayers(active, resolveMaterial, chips
        ? { chipByStep: chips.chipByStep, witnessRatio: chips.witnessRatio || 1 }
        : {});
    const otherDep = resolveLayers(other, resolveMaterial);
    const materialIds = new Set<string>();
    for (const layer of [...activeDep, ...otherDep]) materialIds.add(layer.materialId);
    const air = resolveMaterial(CHAMBER_MEDIUM_ID);
    const substrateId = (chips && chips.chipMaterial) || design.substrate?.material || null;
    return {
        activeDep,
        otherDep,
        materials: Array.from(materialIds),
        chips: chips ? chipsInRunOrder(activeDep.map(layer => layer.chip as number)) : null,
        incidentMat: air,
        substrateId,
        substrateMat: resolveMaterial(substrateId),
        exitMat: air,
        substrateThk: design.substrate?.thickness ?? 1.0,
    };
}

/**
 * Every material the spectrum is computed with, for the data-range check: the
 * chamber medium, the glass of the piece, the layers being deposited, and the
 * other side's layers when the part is read with them on. The design's own
 * media are not among them, because the piece is read in air.
 *
 * @returns {{ id: string, material: object }[]}
 */
export function evaluatedMaterials(deposition: ReturnType<typeof buildDepositionModel>, secondSurface: string) {
    const asEntry = (layer: (typeof deposition.activeDep)[number]) => ({ id: layer.materialId, material: layer.matObj });
    const withOther = !deposition.chips && secondSurface === 'coated';
    return [
        { id: CHAMBER_MEDIUM_ID, material: deposition.incidentMat },
        { id: deposition.substrateId, material: deposition.substrateMat },
        ...deposition.activeDep.map(asEntry),
        ...(withOther ? deposition.otherDep.map(asEntry) : []),
    ];
}

export function effectiveRate(rates: Record<string, string | number>, materialId: string) {
    const rate = parseFloat(rates[materialId] as string);
    return isFinite(rate) && rate > 0 ? rate : 1.0;
}

export function buildLayerTimes(activeDep: DepositionLayer[], rates: Record<string, string | number>) {
    return activeDep.map(layer => layer.thickness / effectiveRate(rates, layer.materialId));
}

export function buildCumulativeTimes(layerTimes: number[]) {
    const cumulative = [0];
    for (const time of layerTimes) cumulative.push(cumulative[cumulative.length - 1]! + time);
    return cumulative;
}

/**
 * Timeline position that puts a chosen layer under the readouts.
 *
 * A boundary belongs to the layer after it, so stopping exactly at the end of
 * layer k reports layer k+1 at zero thickness. Stopping a hair short leaves the
 * layer that was asked for as the current one, with its full thickness down.
 */
export function stepSeekTime(cumulativeTimes: number[], layerTimes: number[], step: number) {
    const index = step - 1;
    return cumulativeTimes[index]! + layerTimes[index]! * (1 - 1e-9);
}

export function deriveProgressState(progress: number, cumulativeTimes: number[], layerTimes: number[], layerCount: number) {
    let state = { layerIdx: layerCount, frac: 1, completedSteps: layerCount };
    if (layerCount === 0) {
        state = { layerIdx: 0, frac: 0, completedSteps: 0 };
    } else {
        for (let index = 0; index < layerCount; index++) {
            if (progress < cumulativeTimes[index + 1]! - 1e-12) {
                const start = cumulativeTimes[index]!;
                const duration = layerTimes[index]!;
                const fraction = duration > 0
                    ? Math.max(0, Math.min(1, (progress - start) / duration))
                    : 1;
                state = { layerIdx: index + 1, frac: fraction, completedSteps: index };
                break;
            }
        }
    }
    return state;
}
