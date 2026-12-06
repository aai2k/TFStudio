import type en from '../../../../constants/locales/en.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
import { depositedSide } from '../../../../utils/monitoring/depositedSide.js';
import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import { designWithPool } from '../../../../utils/synthesis/poolRequest.js';

export type Simulator = 'broadband' | 'monochromatic';
export type Strategy = 'turning' | 'level' | 'time';
export type PlanRow = { lambda: number; strategy: Strategy; order: number; sigmaRelPct: number };
export type Rate = { mean: number; sigma: number; corrTime: number };
export type MaterialDeviation = { reNSyst: number; reNRand: number; systInh: number };
export type LayerResult = {
    targetNm: number; actualNm: number; estimatedNm: number; cutSeconds: number; durationSeconds: number;
    rateNmPerSecond: number; material: string; indexDelta: { dn: number; dk: number; inh: number };
    strategy: Strategy | null;
};
export type SimulationResult = { layers?: LayerResult[]; stopped?: boolean };
export type Monitor = {
    char: 'T' | 'R'; polarization: 's' | 'p' | 'avg'; theta: number; chipMaterial: string;
    lambdaStart: number; lambdaEnd: number; nPoints: number; scanIntervalSec: number; confirmScans: number;
};
export type Settings = {
    rates: Record<string, Rate>; matDev: Record<string, MaterialDeviation>;
    excludeLayers: number[]; relThkErrByLayer: Record<number, number>;
    shutterDelayMeanS: number; shutterDelayRmsS: number;
    sig: { randomPct: number; absNoisePct: number; driftPctPer1000s: number };
    mon: Monitor; monTable: PlanRow[]; seed: number;
};
export type Locale = typeof en;
export type Words = Locale['bbmSim'] | Locale['monoSim'];
export type SpectrumScale = 'auto' | 'fixed';
export type ScaleSetting = { yScale: SpectrumScale; setYScale: (value: SpectrumScale) => void };

export function storedLayers(design: SavedDesign) {
    return depositedSide(design) === 'back' ? [...design.backLayers].reverse() : design.frontLayers;
}

export function settingsFor(design: SavedDesign, simulator: Simulator): Settings {
    const mono = simulator === 'monochromatic';
    const ids = [...new Set(storedLayers(design).map(layer => layer.material || 'Air'))];
    return {
        rates: Object.fromEntries(ids.map(id => [id, { mean: 0.4, sigma: 0.04, corrTime: 3 }])),
        matDev: Object.fromEntries(ids.map(id => [id, { reNSyst: 0, reNRand: 0, systInh: 0 }])),
        excludeLayers: [], relThkErrByLayer: {}, shutterDelayMeanS: 0, shutterDelayRmsS: 0,
        sig: { randomPct: 0.3, absNoisePct: mono ? 0.1 : 0, driftPctPer1000s: 0 },
        mon: { char: 'T', polarization: 'avg', theta: 0, chipMaterial: '',
            lambdaStart: mono && typeof design.spectrumLambdaStart === 'number' ? design.spectrumLambdaStart : 400,
            lambdaEnd: mono && typeof design.spectrumLambdaEnd === 'number' ? design.spectrumLambdaEnd : 800,
            nPoints: 30, scanIntervalSec: mono ? 1 : 3, confirmScans: 2 },
        monTable: storedLayers(design).map(() => ({ lambda: design.referenceWavelength || 550, strategy: 'time', order: 1, sigmaRelPct: 0 })),
        seed: mono ? 0x300fcafe : 0xbbadcafe,
    };
}

export function simulationRequest(design: SavedDesign, simulator: Simulator, settings: Settings) {
    const embedded = settings.mon.chipMaterial
        ? designWithPool(design, [{ id: settings.mon.chipMaterial }])
        : embedDesignMaterials(design);
    return { design: embedded, simulator, settings };
}

export function depositedDesign(source: SavedDesign, results: LayerResult[], elapsed = Infinity): SavedDesign {
    const design = embedDesignMaterials(source);
    const materials = { ...design.materials };
    const side = depositedSide(source);
    const layers = [...storedLayers(source)];
    let time = 0;
    for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i]!;
        const result = results[i]!;
        const duration = result.durationSeconds;
        const fraction = duration <= 0 ? 1 : Math.max(0, Math.min(1, (elapsed - time) / duration));
        time += duration;
        let material = layer.material;
        const { dn, dk } = result.indexDelta;
        if ((dn || dk) && material) {
            let id = `simulation:${side}:${i}`;
            while (materials[id]) id += ':';
            materials[id] = { id, shiftOf: material, dn, dk };
            material = id;
        }
        layers[i] = { ...layer, material, thickness: result.actualNm * fraction };
    }
    return withStoredLayers({ ...design, materials }, layers);
}

function withStoredLayers(design: SavedDesign, layers: SavedLayer[]): SavedDesign {
    return depositedSide(design) === 'back' ? { ...design, backLayers: [...layers].reverse() } : { ...design, frontLayers: layers };
}

export function theoreticalLayer(design: SavedDesign, index: number, fraction: number) {
    return withStoredLayers(design, storedLayers(design).map((layer, i) => ({
        ...layer, thickness: (layer.thickness ?? 0) * (i > index ? 1 : i === index ? fraction : 0),
    })));
}
