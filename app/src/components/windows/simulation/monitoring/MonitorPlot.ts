import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { axisTooltip, cartesianOption, horizontalLegend, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { disposeChart, drawChart, useChartTeardown } from '../../../ui/plotSurface.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useRef } = React;

export type Curve = { name: string; values: number[]; color?: string };
type Props = {
    c: Palette; axis: number[]; curves: Curve[]; xLabel: string; yLabel: string; zero?: boolean;
    range?: [number, number]; mark?: number;
    bars?: boolean;
    categories?: string[]; barColors?: string[];
    showLegend?: boolean; fill?: boolean;
    xEnd?: number;
};

function spectralLines({ axis, curves, mark }: Props) {
    const series = curves.map((curve, i) => lineSeries({ x: axis, y: curve.values, name: curve.name,
        color: curve.color ?? (i === 0 ? '#1f6feb' : '#e5484d'), width: 1.3 }));
    if (series[0] && mark !== undefined) series[0].markLine = { symbol: 'none', data: [{ xAxis: mark }],
        label: { show: false }, lineStyle: { color: '#2da44e', type: 'dashed' } };
    return series;
}

function option(props: Props) {
    const { c, axis, curves, xLabel, yLabel, zero, range, bars, categories, barColors, showLegend = true, xEnd } = props;
    return cartesianOption({
        colors: c, grid: categories ? { left: 38, right: 8, top: 6, bottom: 24 }
            : { left: 50, right: 14, top: showLegend ? 30 : 10, bottom: 38 },
        legend: showLegend ? horizontalLegend({ color: c.text, top: 2 }) : undefined,
        tooltip: axisTooltip({ colors: c }),
        xAxis: bars ? { type: 'category', data: categories ?? axis.map(String), name: xLabel, axisLabel: { color: c.text } }
            : valueAxis({ name: xLabel, color: c.text, gridColor: c.border, nameGap: 26, min: axis[0], max: xEnd ?? axis.at(-1) }),
        yAxis: valueAxis({ name: yLabel, color: c.text, gridColor: c.border, nameGap: 38,
            min: range?.[0] ?? (zero ? 0 : undefined), max: range?.[1] }),
        series: bars ? curves.map(curve => ({ name: curve.name, type: 'bar', animation: false,
            data: curve.values.map((value, i) => ({ value, itemStyle: { color: barColors?.[i] ?? c.accent } })) }))
            : spectralLines(props),
    });
}

export function MonitorPlot(props: Props) {
    const { axis, curves, xLabel, yLabel } = props;
    const surface = useRef<HTMLDivElement>(null);
    const chart = useRef<EChartsType>(null);
    useEffect(() => {
        if (!axis.length || !curves.length) { disposeChart(surface.current, chart); return; }
        drawChart(surface.current, chart, option(props));
    });
    useChartTeardown(surface, chart);
    const sizeClass = props.categories ? 'monitor-sim-bars' : props.fill ? 'monitor-sim-fill' : '';
    return h('div', { ref: surface, className: `monitor-sim-plot ${sizeClass}`,
        'aria-label': `${xLabel} · ${yLabel}` });
}
