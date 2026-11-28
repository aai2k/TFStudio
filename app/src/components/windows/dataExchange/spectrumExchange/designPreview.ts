import type { CurveData } from '../../../../utils/io/spectrumTable/measuredCurve.js';
import type { useDesign } from '../../../../state/DesignContext.js';
type Curve = CurveData & { quantity: string; pol?: string; aoi?: number | null };

/**
 * The design's own spectrum drawn behind a measured curve, at the curve's
 * angle and over its span, so the first thing a preview answers is whether the
 * measurement sits where the design can reach. The import preview draws it,
 * and so does the curve editor. The spectrum is computed by the backend (the
 * `opticalSpectra` analysis here, `designCurves` for the curve editor); what is
 * here is the grid and the series it is asked for.
 */

import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import { resolveEvalMode } from '../../../../utils/physics/optimizer.js';

/**
 * The λ grid a design curve is drawn on behind a measured span: about 600
 * points, no closer than 0.1 nm, and a single point's span widened to one step.
 */
export function previewGrid(min: number, max: number) {
    const span = Math.max(0, max - min);
    const step = span > 0 ? Math.max(0.1, span / 600) : 1;
    return { lambdaStart: min, lambdaEnd: max > min ? max : min + step, lambdaStep: step };
}

/** Which series of a computed spectrum stands for a T, R or A curve at its polarization. */
export function designSeriesKey(curve: Curve) {
    if (curve.quantity === 'A') return 'A';
    return curve.pol === 's' || curve.pol === 'p' ? `${curve.quantity}${curve.pol}` : curve.quantity;
}

/**
 * What the design's spectrum behind `curve` is asked of the backend: `{ range, error, payload }`.
 * `range` is the span the curve shows, `{ min, max }` in nm; `error` is 'empty' for a curve with
 * no point in its trim and 'materials' while a design material is missing, and then `payload` is
 * null; otherwise `payload` is the `opticalSpectra` request. Draw what the merit function
 * scores: in whole-sample mode the total spectrum, not the single front surface, since a
 * measurement of a coated substrate is a whole-sample measurement, and under a cone of incidence
 * the cone average, the spectrum Optical Evaluation shows.
 */
export function planDesignPreview(design: ReturnType<typeof useDesign>['design'], curve: Curve | null, missingMaterialIds: string[]) {
    if (!curve) return { range: null, error: null, payload: null };
    const visible = measuredCurveData(curve);
    if (!visible.x.length) return { range: null, error: 'empty', payload: null };
    const range = { min: visible.x[0]!, max: visible.x[visible.x.length - 1]! };
    if (missingMaterialIds.length) return { range, error: 'materials', payload: null };
    return {
        range, error: null,
        payload: {
            designs: [design],
            params: { ...previewGrid(range.min, range.max), thetas: [curve.aoi ?? 0] },
            evalModes: [resolveEvalMode(design)],
        },
    };
}