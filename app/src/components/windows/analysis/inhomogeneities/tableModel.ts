/**
 * The numbers behind the overlay: at each wavelength the homogeneous design's
 * value and the value with the graded interfaces in place, for whichever
 * channels are plotted.
 */

import { enabledOverlayCurves } from './figure.js';
import type { Spectrum } from './figure.js';
import type en from '../../../../constants/locales/en.js';

// Fractions of 1, shown and written in percent. A design with no baseline
// spectrum leaves the homogeneous column empty rather than printing a zero it
// did not compute.
const PERCENT = { fmt: (value: number | null | undefined) => (value == null ? '' : (value * 100).toFixed(4)), scale: 100 };

export function overlayColumns(t: typeof en, showCurves: Record<string, boolean>) {
    const ih = t.inhomogeneities;
    const columns: { key: string; label: string; fmt: (value: number | null | undefined) => string; scale?: number }[] = [{ key: 'lambda', label: t.spectralAxis.lambdaShort, fmt: value => value!.toFixed(1) }];
    for (const key of enabledOverlayCurves(showCurves)) {
        columns.push({ key: `${key}0`, label: `${key} ${ih.colHomogeneous}`, ...PERCENT });
        columns.push({ key, label: `${key} ${ih.colGraded}`, ...PERCENT });
    }
    return columns;
}

export function overlayRows(baseline: Spectrum | null, perturbed: Spectrum | null, showCurves: Record<string, boolean>) {
    if (!perturbed?.lambda?.length) return [];
    const keys = enabledOverlayCurves(showCurves).filter(key => perturbed[key]);
    return perturbed.lambda.map((lambda, index) => {
        const row: Record<string, number | null | undefined> = { lambda };
        for (const key of keys) {
            row[`${key}0`] = baseline?.[key] ? baseline[key]![index] : null;
            row[key] = perturbed[key]![index];
        }
        return row;
    });
}
