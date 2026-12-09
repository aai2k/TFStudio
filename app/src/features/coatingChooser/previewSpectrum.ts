import { previewCurves, type PreviewPlotSpec } from '../../components/windows/design/coatingLibrary/PreviewPlot.js';
import { entrySpectrumOf, PREVIEW_POINTS } from '../../utils/coatingLibrary/entryModel.js';
import { designRangeCoverage } from '../../utils/materials/materialRange.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import { computedMaterialIds, resolveDesignMaterial } from '../../utils/materials/designMaterials.js';

export function spectrumPlan(design: SavedDesign | undefined, range: readonly number[], angle: number) {
    if (!design) return {};
    if (missingMaterials(design)) return { issue: 'materials' } as const;
    const [from, to] = range as readonly [number, number];
    const invalidRange = !range.every(Number.isFinite) || from <= 0 || from >= to;
    if (invalidRange || design.frontLayers.some(layer => !Number.isFinite(layer.thickness))) return { issue: 'evaluation' } as const;
    const { covered, offenders } = designRangeCoverage(design, range, 'front');
    const lambdaStart = Math.max(from, covered?.[0] ?? from);
    const lambdaEnd = Math.min(to, covered?.[1] ?? to);
    if (lambdaEnd <= lambdaStart || (!covered && offenders.length)) return { issue: 'coverage' } as const;
    const clipped = lambdaStart !== from || lambdaEnd !== to;
    const request = { designs: [design], evalModes: ['front'],
        params: { lambdaStart, lambdaEnd, lambdaStep: (lambdaEnd - lambdaStart) / (PREVIEW_POINTS - 1), thetas: [angle] } };
    return { request, clipped };
}

function missingMaterials(design: SavedDesign) {
    return !design.substrate?.material || design.frontLayers.some(layer => !layer.material) ||
        computedMaterialIds(design, 'front').some(id => resolveDesignMaterial(design, id).status === 'missing');
}

export function validPreviewSpectrum(result: Parameters<typeof entrySpectrumOf>[0], spec: PreviewPlotSpec) {
    const data = entrySpectrumOf(result);
    if (!data || data.lambda.length < 2) return null;
    const series = [data.lambda, ...previewCurves(spec).map(([key]) => data[key])];
    return series.every(values => values?.length === data.lambda.length && values.every(Number.isFinite)) ? data : null;
}
