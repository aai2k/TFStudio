import { buildTableColumns, measuredTraces, seriesLabel } from './model.js';
import type { WavelengthBand } from './bandMeasurements.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';

type View = { number: number; design: SavedDesign };
type Words = typeof en.opticalEval;
type Source = { design: SavedDesign; lambda: number[]; ys: number[] } | { samples: { x: number[]; y: number[] } };
export type BandCurve = { id: string; label: string; key: string; aoi: number } & Source;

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

export function measuredBandCurves(overlays: Parameters<typeof measuredTraces>[0],
    yScale: string | undefined, limits: WavelengthBand, oe: Words): BandCurve[] {
    const curves: BandCurve[] = [];
    const labels: Record<string, string> = oe.curveLabels;
    // Older files can have missing or duplicate IDs until Measured Spectra opens.
    // Count before filtering so toggling a trace never renumbers the others.
    const ids = (overlays || []).map(curve => curve?.id);
    for (const { curve, data: samples } of measuredTraces(overlays, yScale)) {
        if (samples.x[0]! > limits[1] || samples.x.at(-1)! < limits[0]) continue;
        const key = curve.quantity + (curve.pol === 's' || curve.pol === 'p' ? curve.pol : '');
        const aoi = curve.aoi ?? 0;
        const label = oe.measurement.measuredCurve(`${labels[key]} @ ${aoi}°`, curve.name);
        const unique = curve.id && ids.indexOf(curve.id) === ids.lastIndexOf(curve.id);
        const id = unique ? 'measured/' + curve.id : 'measured-row/' + overlays!.indexOf(curve);
        curves.push({ id, key, aoi, label, samples });
    }
    return curves;
}
