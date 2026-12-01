import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { axisTooltip, cartesianOption, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { legendAbove, plotMargin } from '../chrome/plot.js';
import { monteCarloCorridor, monteCarloPlotX, monteCarloViewAxis, monteCarloViewLabel } from './viewModel.js';
import type { EChartsType, LineSeriesOption } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { CompletedMonteCarloView } from './monteCarloTypes.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useRef } = React;

type Props = {
    result: CompletedMonteCarloView;
    c: Palette;
    t: typeof en;
    corridorSigma: number;
    showEnvelope: boolean;
    yRange?: readonly [number | null, number | null];
};

function corridorSeries(result: CompletedMonteCarloView, x: number[], k: number, color: string, label: string) {
    const { lower, upper } = monteCarloCorridor(result.spread, result.view, k);
    const height = upper.map((value, i) => value == null ? null : value - lower[i]!);
    const base = lineSeries({
        x, y: lower, name: '__corridor_base__', color: 'transparent',
        width: 0, stack: 'corridor', areaStyle: { color: 'transparent', opacity: 0 }, silent: true,
    });
    const band = lineSeries({
        x, y: height, name: label, color,
        width: 0, stack: 'corridor', areaStyle: { color, opacity: 0.2 }, silent: true,
    });
    // Dispersion may be negative. Stack each width on its corresponding lower bound.
    return [{ ...base, stackStrategy: 'all' }, { ...band, stackStrategy: 'all' }] satisfies LineSeriesOption[];
}

export function buildErrorOption({ result, c, t, corridorSigma, showEnvelope, yRange, color }: Props & { color: string }) {
    const { view, spread } = result;
    const { theory, mean, envLower, envUpper } = spread;
    const colors = { background: c.bg, paper: c.panel, grid: c.border, text: c.text };
    const axis = monteCarloViewAxis(view, t, spread);
    const label = monteCarloViewLabel(view, t);
    const x = monteCarloPlotX(view, spread.x);
    const ea = t.errorAnalysis;
    const bandLabel = ea.chartCorridor(corridorSigma);
    const nominal = lineSeries({ x, y: theory, name: ea.chartTheoretical(label), color, width: 2 });
    const reference = view.kind === 'delay' ? (view.quantity === 'phase' ? spread.referenceNm : view.referenceNm) : undefined;
    const lines = spread.layerBounds || (reference != null && reference >= x[0]! && reference <= x.at(-1)! ? [reference] : []);
    if (lines.length) nominal.markLine = {
        silent: true, symbol: 'none', label: { show: false },
        lineStyle: { color: c.textDim, width: 1, opacity: 0.45, type: 'dotted' },
        data: lines.map(xAxis => ({ xAxis })),
    };
    const series: LineSeriesOption[] = [
        ...corridorSeries(result, x, corridorSigma, color, bandLabel),
        lineSeries({ x, y: mean, name: ea.chartMean, color, width: 1.5, dash: 'dot' }),
        nominal,
    ];
    const legend = [bandLabel, ea.chartMean, nominal.name as string];
    if (showEnvelope) {
        series.push(
            lineSeries({ x, y: envLower, name: ea.chartEnvelopeMin, color, width: 1, dash: 'dash' }),
            lineSeries({ x, y: envUpper, name: ea.chartEnvelope, color, width: 1, dash: 'dash' }),
        );
        legend.push(ea.chartEnvelopeMin, ea.chartEnvelope);
    }
    return cartesianOption({
        colors,
        grid: plotMargin(),
        legend: { ...legendAbove({ color: c.text }), data: legend },
        fileName: `montecarlo_${view.kind}`,
        tooltip: axisTooltip({ colors: c, valueSuffix: ` ${axis.yUnit}` }),
        xAxis: valueAxis({ name: axis.xLabel, color: c.text, gridColor: c.border, wavelength: view.kind !== 'field' }),
        yAxis: valueAxis({
            name: axis.yLabel, color: c.text, gridColor: c.border, min: yRange?.[0] ?? axis.min,
            max: yRange?.[1] ?? undefined, scale: view.kind === 'delay' || view.kind === 'spectrum' && view.yScale === 'dB', splitNumber: 10,
        }),
        series,
    });
}

export function ErrorChart(props: Props) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const spectrum = useAnalysisColors('errorAnalysis');
    const field = useAnalysisColors('eFieldEvaluation');
    const delay = useAnalysisColors('gdGddEvaluation');
    const { view } = props.result;
    const color = (view.kind === 'spectrum' ? spectrum[view.char] : view.kind === 'field' ? field[view.polarization] : delay.curve) ?? props.c.accent;
    useEffect(() => { drawChart(divRef.current, chartRef, buildErrorOption({ ...props, color })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%', minHeight: 200 } });
}
