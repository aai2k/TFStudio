import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { lineSeries } from '../../../ui/chartOptions.js';
import { percentSpectrumOption } from '../chrome/plot.js';
import type { Spectrum } from './model.js';
export type { Spectrum } from './model.js';

const DEFAULT_NAMES = { homogeneous: 'base', graded: 'graded' };

// Same shape as Optical Evaluation's: one pill per quantity, one button per
// polarization inside it. Every polarization is already in the computed
// spectrum, so switching one on costs nothing.
export const CURVE_GROUPS = [
    { q: 'T', members: [{ pol: 'avg', key: 'T' }, { pol: 's', key: 'Ts' }, { pol: 'p', key: 'Tp' }] },
    { q: 'R', members: [{ pol: 'avg', key: 'R' }, { pol: 's', key: 'Rs' }, { pol: 'p', key: 'Rp' }] },
    { q: 'A', members: [{ pol: 'avg', key: 'A' }, { pol: 's', key: 'As' }, { pol: 'p', key: 'Ap' }] },
];

// The curves in plot and table order, read off the switches so a switch never
// exists without a curve to draw.
export const OVERLAY_CURVES = CURVE_GROUPS.flatMap(group => group.members.map(member => member.key)) as import('./model.js').CurveKey[];
export function enabledOverlayCurves(showCurves: Record<string, boolean> | null | undefined) { return OVERLAY_CURVES.filter(key => showCurves?.[key]); }

export function buildOverlaySeries(baseline: Spectrum | null, perturbed: Spectrum | null, showCurves: Record<string, boolean>,
                                   colors: Record<string, string> = ANALYSIS_DEFAULTS.inhomogeneities.colors,
                                   names = DEFAULT_NAMES) {
    if (!perturbed) return [];
    const series = [];
    const pct = (values: number[]) => values.map(value => value * 100);
    for (const key of enabledOverlayCurves(showCurves)) {
        if (!perturbed[key]) continue;
        if (baseline?.[key]) {
            const reference = lineSeries({
                x: baseline.lambda, y: pct(baseline[key]!), name: `${key} ${names.homogeneous}`,
                color: colors[key], dash: 'dot', width: 1.4, silent: true,
            });
            reference.lineStyle!.opacity = 0.55;
            series.push(reference);
        }
        series.push(lineSeries({
            x: perturbed.lambda, y: pct(perturbed[key]!), name: `${key} ${names.graded}`,
            color: colors[key], width: 2,
        }));
    }
    return series;
}

export function buildOverlayOption({ baseline, perturbed, showCurves, colors, names, c, lambdaAxis }: { baseline: Spectrum | null; perturbed: Spectrum | null; showCurves: Record<string, boolean>; colors?: Record<string, string>; names?: typeof DEFAULT_NAMES; c: Parameters<typeof percentSpectrumOption>[0]['c']; lambdaAxis: string }) {
    return percentSpectrumOption({
        c, fileName: 'interlayers', lambdaAxis,
        series: buildOverlaySeries(baseline, perturbed, showCurves, colors, names),
    });
}
