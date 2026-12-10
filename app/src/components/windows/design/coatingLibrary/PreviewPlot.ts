import { entrySpectrumOf, entrySpectrumRequest } from '../../../../utils/coatingLibrary/entryModel.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { disposeChart, drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import {
    axisTooltip, cartesianOption, dimmedBandSeries, horizontalLegend, lineSeries, valueAxis,
} from '../../../ui/chartOptions.js';
import type { EChartsType } from 'echarts';
import type { makeCoatingEntry } from '../../../../utils/coatingLibrary/entryModel.js';
declare const React: typeof import('react');
type Entry = ReturnType<typeof makeCoatingEntry>;
export type PreviewPlotSpec = Pick<Entry, 'aoi' | 'bands' | 'polarization'> & { reflectionOnly?: boolean };
type Spectrum = { lambda: number[]; T: number[]; R: number[]; A: number[]; Ts: number[]; Tp: number[]; Rs: number[]; Rp: number[] };
type Colors = { text: string; textDim: string; border: string; panel: string };
type Strings = { band: string; pols: Record<string, string>; previewAt: (angle: number, pol: string) => string; noPreview: string };

const { createElement: h, useEffect, useMemo, useRef } = React;

// At normal incidence s and p coincide, so T, R and A are the whole story. At
// an angle the coating is specified by its s and p behaviour, so those are
// drawn as pairs (solid s, dashed p) and absorptance is left out.
const NORMAL_CURVES: [keyof Omit<Spectrum, 'lambda'>, string, string, string][] = [
    ['T', 'T', '#4fc3f7', 'solid'],
    ['R', 'R', '#ef5350', 'solid'],
    ['A', 'A', '#ffb74d', 'solid'],
];
const OBLIQUE_CURVES: [keyof Omit<Spectrum, 'lambda'>, string, string, string][] = [
    ['Ts', 'Ts', '#4fc3f7', 'solid'],
    ['Tp', 'Tp', '#4fc3f7', 'dashed'],
    ['Rs', 'Rs', '#ef5350', 'solid'],
    ['Rp', 'Rp', '#ef5350', 'dashed'],
];

export function previewCurves({ aoi, reflectionOnly }: PreviewPlotSpec) {
    const curves = aoi > 0 ? OBLIQUE_CURVES : NORMAL_CURVES;
    return reflectionOnly ? curves.filter(([key]) => key.startsWith('R')) : curves;
}

/** ECharts option for a coating's spectrum, the design bands marked and the angle stated. */
export function buildPreviewOption(spectrum: Spectrum, entry: PreviewPlotSpec, c: Colors, ts: Strings, lambdaAxis: string) {
    const series = [
        ...dimmedBandSeries((entry.bands as [number, number][]).map(([x0, x1], i) => ({ x0, x1, label: i === 0 ? ts.band : '' })), c),
        ...previewCurves(entry).map(([key, name, color, dash]) => lineSeries({
            x: spectrum.lambda, y: spectrum[key].map(value => value * 100), name, color, width: 1.6, dash,
        })),
    ];
    return cartesianOption({
        colors: c,
        grid: { left: 44, right: 12, top: 40, bottom: 32 },
        title: {
            text: ts.previewAt(entry.aoi, ts.pols[entry.polarization] || entry.polarization),
            left: 44, top: 0, textStyle: { fontSize: 11, fontWeight: 'normal', color: c.textDim },
        },
        legend: horizontalLegend({ color: c.text, top: 16 }),
        tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
        xAxis: valueAxis({
            name: lambdaAxis, color: c.text, gridColor: c.border, nameGap: 24,
            min: spectrum.lambda[0], max: spectrum.lambda.at(-1), wavelength: true,
        }),
        yAxis: valueAxis({ name: '%', color: c.text, gridColor: c.border, min: 0, max: 100, interval: 10, nameGap: 30 }),
        series,
    });
}

export function PreviewPlot({ entry, c, ts, lambdaAxis, height = 240 }: { entry: Entry; c: Colors; ts: Strings; lambdaAxis: string; height?: number }) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    // A material the entry uses computes from its catalog when one holds it, so
    // a catalog edit changes the spectrum while the entry stays the same.
    const catalogRevision = useCatalogRevision();
    const request = useMemo(() => entrySpectrumRequest(entry), [entry, catalogRevision]);
    const answer = useAnalysisEvaluation<Parameters<typeof entrySpectrumOf>[0]>(true, 'opticalSpectra', request);
    const spectrum = useMemo<Spectrum | { error: string; pending?: boolean }>(
        () => entrySpectrumOf(answer.data) || (answer.error ? { error: answer.error } : { error: 'pending', pending: true }),
        [answer]);
    useEffect(() => {
        if ('error' in spectrum) disposeChart(divRef.current, chartRef);
        else drawChart(divRef.current, chartRef, buildPreviewOption(spectrum, entry, c, ts, lambdaAxis));
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { style: { position: 'relative', width: '100%', height } },
        h('div', { ref: divRef, style: { width: '100%', height } }),
        'error' in spectrum && !spectrum.pending && h('div', {
            style: {
                position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
                justifyContent: 'center', color: c.textDim, fontSize: 12, fontStyle: 'italic',
                background: c.panel, pointerEvents: 'none', padding: 12, textAlign: 'center',
            },
        }, ts.noPreview),
    );
}
