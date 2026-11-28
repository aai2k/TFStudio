import { buildOverlayOption } from './figure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { EChartsType } from 'echarts';
import type en from '../../../../constants/locales/en.js';
import type { Spectrum } from './model.js';
declare const React: typeof import('react');

const { createElement: h, useEffect, useRef } = React;

export function OverlayChart({ baseline, perturbed, showCurves, c, t }: { baseline: Spectrum | null; perturbed: Spectrum | null; showCurves: Record<string, boolean>; c: Parameters<typeof buildOverlayOption>[0]['c']; t: typeof en }) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    const colors = useAnalysisColors('inhomogeneities');
    const names = { homogeneous: t.inhomogeneities.traceHomogeneous, graded: t.inhomogeneities.traceWithInterlayers };
    useEffect(() => { drawChart(divRef.current, chartRef, buildOverlayOption({
        baseline, perturbed, showCurves, colors, names, c,
        lambdaAxis: t.spectralAxis.lambdaShort,
    })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
