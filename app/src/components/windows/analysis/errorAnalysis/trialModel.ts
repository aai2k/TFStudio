import { designMaterialName } from '../../../../utils/materials/designMaterials.js';
import { displayLayerLabel, orderSubstrateFirst } from '../layerSensitivity/viewModel.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
type Trial = { spec?: { allPass?: boolean } | null; dThkF?: number[] | null; dThkB?: number[] | null; dnF?: number[] | null; dnB?: number[] | null; dkF?: number[] | null; dkB?: number[] | null };
type Identity = { label: string; material: string };
type LayerStats = Identity & { side: 'F' | 'B'; idx: number; nominal: number; sumSq: number; sumAbsFail: number; nFail: number; sumAbsPass: number; nPass: number; rms: number; meanFail: number; meanPass: number; offender: number };
type LayerInput = { design: SavedDesign; front: SavedLayer[]; back: SavedLayer[]; hasFront: boolean; hasBack: boolean };

// A layer as the Design Editor shows it: front layers are stored air side
// first but F1 is the one on the substrate, and the material goes by its name,
// not its catalog id.
function layerIdentity(design: SavedDesign, side: 'F' | 'B', index: number, layer: SavedLayer, frontCount: number) {
    return {
        label: displayLayerLabel({ side: side === 'F' ? 'front' : 'back', layerIndex: index }, frontCount),
        material: designMaterialName(design, layer.material),
    };
}

export function hasPerturbableLayers(design: SavedDesign | null | undefined, evalMode: string) {
    const hasFront = !!design?.frontLayers?.length;
    const hasBack = !!design?.backLayers?.length;
    const byMode = { back: hasBack, front: hasFront };
    return evalMode in byMode ? byMode[evalMode as keyof typeof byMode] : (hasFront || hasBack);
}

function layerAccumulator(side: 'F' | 'B', idx: number, layer: SavedLayer, identity: Identity): LayerStats {
    return {
        side,
        idx,
        ...identity,
        nominal: layer.thickness || 0,
        sumSq: 0,
        sumAbsFail: 0,
        nFail: 0,
        sumAbsPass: 0,
        nPass: 0,
    } as LayerStats;
}

function accumulateTrial(acc: LayerStats[], trial: Trial) {
    const hasSpec = !!trial.spec;
    const failed = hasSpec && trial.spec!.allPass === false;
    const dF = trial.dThkF || [];
    const dB = trial.dThkB || [];
    for (const layer of acc) {
        const d = layer.side === 'F' ? (dF[layer.idx] || 0) : (dB[layer.idx] || 0);
        layer.sumSq += d * d;
        if (hasSpec && failed) {
            layer.sumAbsFail += Math.abs(d);
            layer.nFail++;
        } else if (hasSpec) {
            layer.sumAbsPass += Math.abs(d);
            layer.nPass++;
        }
    }
    return { hasSpec, failed };
}

function finalizeLayerStatistics(acc: LayerStats[], trialCount: number) {
    const n = trialCount || 1;
    for (const layer of acc) {
        layer.rms = Math.sqrt(layer.sumSq / n);
        layer.meanFail = layer.nFail ? layer.sumAbsFail / layer.nFail : 0;
        layer.meanPass = layer.nPass ? layer.sumAbsPass / layer.nPass : 0;
        layer.offender = layer.meanFail - layer.meanPass;
    }
}

export function buildLayerStatistics({ trials, design, front, back, hasFront, hasBack }: LayerInput & { trials: Trial[] }) {
    const acc: LayerStats[] = [];
    const add = (side: 'F' | 'B') => (layer: SavedLayer, i: number) =>
        acc.push(layerAccumulator(side, i, layer, layerIdentity(design, side, i, layer, front.length)));
    if (hasFront) front.forEach(add('F'));
    if (hasBack) back.forEach(add('B'));

    let nFailTrials = 0;
    let nPassTrials = 0;
    for (const trial of trials) {
        const { hasSpec, failed } = accumulateTrial(acc, trial);
        if (hasSpec && failed) nFailTrials++;
        else if (hasSpec) nPassTrials++;
    }
    finalizeLayerStatistics(acc, trials.length);
    return {
        byOffender: [...acc].sort((x, y) => y.offender - x.offender),
        byRms: [...acc].sort((x, y) => y.rms - x.rms),
        nFailTrials,
        nPassTrials,
    };
}

export function buildSpectralSpread(result: { lambda?: number[]; stdev?: number[]; mean?: number[] }, corridorSigma: number) {
    const lam = result.lambda || [];
    const sd = result.stdev || [];
    const mean = result.mean || [];
    const k = corridorSigma > 0 ? corridorSigma : 1;
    const n = sd.length || 1;
    let sumSig = 0;
    let sumWidth = 0;
    let maxSig = -1;
    let maxLam = null;
    for (let i = 0; i < sd.length; i++) {
        sumSig += sd[i]!;
        const lo = Math.max(0, (mean[i] ?? 0) - k * sd[i]!);
        const hi = Math.min(1, (mean[i] ?? 0) + k * sd[i]!);
        sumWidth += hi - lo;
        if (sd[i]! > maxSig) {
            maxSig = sd[i]!;
            maxLam = lam[i]!;
        }
    }
    return {
        meanSig: sumSig / n,
        meanWidth: sumWidth / n,
        maxSig: Math.max(0, maxSig),
        maxLam,
    };
}

/** The trial's layers in the order the Design Editor lists them, from the substrate: F1 up, then B1 up. */
export function buildTrialDetailRows({ design, front, back, trial, hasFront, hasBack }: LayerInput & { trial?: Trial | null }) {
    const rows: (Identity & { side: 'front' | 'back'; layerIndex: number; nominal: number; dThk: number; dn?: number; dk?: number })[] = [];
    if (hasFront) front.forEach((layer, i) => rows.push({
        ...layerIdentity(design, 'F', i, layer, front.length), side: 'front', layerIndex: i, nominal: layer.thickness || 0,
        dThk: trial?.dThkF?.[i] ?? 0, dn: trial?.dnF?.[i], dk: trial?.dkF?.[i],
    }));
    if (hasBack) back.forEach((layer, i) => rows.push({
        ...layerIdentity(design, 'B', i, layer, front.length), side: 'back', layerIndex: i, nominal: layer.thickness || 0,
        dThk: trial?.dThkB?.[i] ?? 0, dn: trial?.dnB?.[i], dk: trial?.dkB?.[i],
    }));
    return orderSubstrateFirst(rows, front.length);
}

function applyThicknessDeltas(layers: SavedLayer[], deltas: number[] | null | undefined) {
    return layers.map((layer, i) => {
        if (!deltas) return layer;
        return { ...layer, thickness: Math.max(0, (layer.thickness || 0) + (deltas[i] || 0)) };
    });
}

export function loadTrialThicknesses({ front, back, dThkF, dThkB, checkpoint, updateDesign }: { front: SavedLayer[]; back: SavedLayer[]; dThkF?: number[] | null; dThkB?: number[] | null; checkpoint?: () => void; updateDesign: (patch: Partial<SavedDesign>) => void }) {
    const patch: Partial<SavedDesign> = {};
    if (front.length) patch.frontLayers = applyThicknessDeltas(front, dThkF);
    if (back.length) patch.backLayers = applyThicknessDeltas(back, dThkB);
    checkpoint?.();
    updateDesign(patch);
}
