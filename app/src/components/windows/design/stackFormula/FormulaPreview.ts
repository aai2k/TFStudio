import type { EChartsType } from 'echarts';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { axisTooltip, cartesianOption, horizontalLegend, lineSeries, niceTickInterval, valueAxis } from '../../../ui/chartOptions.js';
import { disposeChart, drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import type { FormulaRecipe } from './recipe.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useMemo, useRef } = React;
type Trace = 'T' | 'R' | 'Ts' | 'Tp';
type Spectrum = { lambda: number[]; series: Record<Trace, number[]>[] };
type Args = { source: SavedDesign; recipe: FormulaRecipe; angle?: number; edge?: boolean };
const COLORS = { R: '#ef5350', T: '#4fc3f7', Ts: '#4fc3f7', Tp: '#4fc3f7' };

export function previewDomain(ref: number) {
    const wavelength = Number.isFinite(ref) && ref > 0 ? ref : 550;
    const low = Math.max(1, wavelength * 0.5);
    const high = wavelength * 1.75;
    const span = high - low;
    const interval = span <= 1000 ? 50 : niceTickInterval(span, { targetTicks: 10 });
    return { lambdaStart: Math.max(1, Math.floor(low / interval) * interval),
        lambdaEnd: Math.ceil(high / interval) * interval, interval };
}

export function formulaSpectrumRequest({ source, recipe, angle = 0 }: Args) {
    const { lambdaStart, lambdaEnd } = previewDomain(recipe.refLambda);
    const design = { ...source, cone: undefined, surfaceMode: 'front_only',
        incidentMedium: recipe.side === 'back' ? recipe.exit : recipe.incident,
        substrate: { material: recipe.substrate, thickness: 1 }, frontLayers: recipe.layers, backLayers: [] };
    return { designs: [design], evalModes: ['front'], params: { lambdaStart, lambdaEnd,
        lambdaStep: Math.max(1, (lambdaEnd - lambdaStart) / 300), thetas: [angle] } };
}

export function FormulaPreview({ source, recipe, c, label, noPreview, angle, edge, height = 220 }: Args & {
    c: Palette; label: string; noPreview: string; height?: number | string;
}) {
    const request = useMemo(() => formulaSpectrumRequest({ source, recipe, angle }), [source, recipe, angle]);
    const { data, error } = useAnalysisEvaluation<Spectrum[]>(true, 'opticalSpectra', request);
    const surface = useRef<HTMLDivElement>(null);
    const chart = useRef<EChartsType>(null);
    useEffect(() => {
        const spectrum = data?.[0];
        const values = spectrum?.series?.[0];
        if (!spectrum || !values) { disposeChart(surface.current, chart); return; }
        const names: Trace[] = edge ? ['Ts', 'Tp', 'T'] : ['T', 'R'];
        const x = spectrum.lambda;
        const { interval } = previewDomain(recipe.refLambda);
        const series = names.map(name => lineSeries({ x, y: values[name].map(y => y * 100), name,
            color: edge && name === 'T' ? c.text : COLORS[name], dash: name === 'Tp' ? 'dashed' : 'solid', width: 1.6 }));
        if (edge) series[0]!.markLine = {
            silent: true, symbol: 'none', label: { show: false },
            lineStyle: { color: c.textDim, width: 1, type: 'dotted' }, data: [{ xAxis: recipe.refLambda }],
        };
        drawChart(surface.current, chart, cartesianOption({
            colors: c, grid: { left: 48, right: 12, top: 28, bottom: 34 },
            legend: horizontalLegend({ color: c.text, top: 0 }),
            tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
            xAxis: valueAxis({ name: label, color: c.text, gridColor: c.border, nameGap: 26,
                min: x[0], max: x.at(-1), interval, wavelength: true }),
            yAxis: valueAxis({ name: '%', color: c.text, gridColor: c.border, min: 0, max: 100, interval: 10 }),
            series,
        }));
    }, [data, c, edge, label, recipe.refLambda]);
    useChartTeardown(surface, chart);
    return h('div', { style: { height } }, h('div', { ref: surface, style: { width: '100%', height: '100%' } }),
        error && h('span', { role: 'status' }, noPreview));
}
