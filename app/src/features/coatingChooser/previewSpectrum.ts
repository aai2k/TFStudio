import { previewCurves, type PreviewPlotSpec } from '../../components/windows/design/coatingLibrary/PreviewPlot.js';
import { coveredPreviewRange, entryDesign, entrySpectrumOf, PREVIEW_POINTS } from '../../utils/coatingLibrary/entryModel.js';
import type { CoatingEntry } from '../../utils/coatingLibrary/types.js';
import type { SavedDesign, SavedLayer } from '../../utils/io/newDesign.js';
import { computedMaterialIds, resolveDesignMaterial } from '../../utils/materials/designMaterials.js';

export type PreviewDesign = SavedDesign | ReturnType<typeof entryDesign>;

/** Bare and prefixed built-in IDs resolve to the same material. Embedded records with matching IDs can differ. */
export function libraryComparison(part: SavedDesign | undefined, entry: CoatingEntry | undefined, blackBacking?: boolean) {
    if (!part || !entry) return;
    const library = entryDesign(entry);
    const differentMedium = resolveDesignMaterial(part, part.incidentMedium || 'Air').material !==
        resolveDesignMaterial(library, entry.incidentMedium).material;
    const differentSubstrate = resolveDesignMaterial(part, part.substrate?.material).material !==
        resolveDesignMaterial(library, entry.substrate).material;
    if (differentMedium || differentSubstrate || blackBacking) return { part, library, differentMedium, blackBacking };
}

export function spectrumPlan(design: PreviewDesign | undefined, range: readonly number[], spec: PreviewPlotSpec) {
    if (!design) return {};
    if (missingMaterials(design)) return { issue: 'materials' } as const;
    const [from, to] = range as readonly [number, number];
    const invalidRange = !range.every(Number.isFinite) || from <= 0 || from >= to;
    const layers: SavedLayer[] = design.frontLayers;
    if (invalidRange || layers.some(layer => !Number.isFinite(layer.thickness))) return { issue: 'evaluation' } as const;
    const { range: covered, offenders, missed } = coveredPreviewRange(design, range, spec.bands);
    if (!covered) return { issue: 'coverage', offenders } as const;
    const [lambdaStart, lambdaEnd] = covered;
    const clipped = lambdaStart !== from || lambdaEnd !== to;
    const request = { designs: [design], evalModes: ['front'],
        params: { lambdaStart, lambdaEnd, lambdaStep: (lambdaEnd - lambdaStart) / (PREVIEW_POINTS - 1), thetas: [spec.aoi] } };
    return { request, clipped, missed };
}

function missingMaterials(design: PreviewDesign) {
    return !design.substrate?.material || design.frontLayers.some(layer => !layer.material) ||
        computedMaterialIds(design, 'front').some(id => resolveDesignMaterial(design, id).status === 'missing');
}

export function validPreviewSpectrum(result: Parameters<typeof entrySpectrumOf>[0], spec: PreviewPlotSpec) {
    const data = entrySpectrumOf(result);
    if (!data || data.lambda.length < 2) return null;
    const series = [data.lambda, ...previewCurves(spec).map(([key]) => data[key])];
    return series.every(values => values?.length === data.lambda.length && values.every(Number.isFinite)) ? data : null;
}
