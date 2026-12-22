import { buildTableColumns, seriesLabel } from './model.js';
import { sampledSpectra, traceLabel } from './sampledSpectra.js';
import type { WavelengthBand } from './bandMeasurements.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';

type View = { number: number; design: SavedDesign };
type Words = typeof en.opticalEval;
type Source = { design: SavedDesign; lambda: number[]; ys: number[] } | { samples: { x: number[]; y: number[] } };
export type BandCurve = { id: string; label: string; compact?: string; key: string; aoi: number } & Source;

/** Measure always names the angle, including when a single angle is plotted. */
export function calculatedBandCurves(data: Parameters<typeof buildTableColumns>[0], views: View[],
    showCurves: Record<string, boolean>, yScale: string | undefined, labels: Words['curveLabels']): BandCurve[] {
    const curves: BandCurve[] = [];
    for (const column of buildTableColumns(data, showCurves, undefined, yScale)) {
        const { cv, theta, env, ys } = column;
        const view = env ? views.find(item => item.number === env.number) : views[0];
        if (!view || !Number.isFinite(theta)) continue;
        curves.push({
            id: [env?.number, theta, cv.key].join('/'), key: cv.key, aoi: theta,
            label: seriesLabel(labels[cv.key], column, true), design: view.design, lambda: data.lambda, ys,
        });
    }
    return curves;
}

export function measuredBandCurves(overlays: Parameters<typeof sampledSpectra>[0],
    targets: Parameters<typeof sampledSpectra>[1], yScale: string | undefined, limits: WavelengthBand, oe: Words): BandCurve[] {
    const curves: BandCurve[] = [];
    for (const trace of sampledSpectra(overlays, targets, yScale)) {
        const { id, key, aoi, samples } = trace;
        if (samples.x[0]! > limits[1] || samples.x.at(-1)! < limits[0]) continue;
        const label = traceLabel(trace, oe.curveLabels, oe.measurement.measuredCurve);
        const compact = traceLabel(trace, oe.curveLabels, (channel, name) => channel + ' · ' + name);
        curves.push({ id, key, aoi, label, compact, samples });
    }
    return curves;
}
