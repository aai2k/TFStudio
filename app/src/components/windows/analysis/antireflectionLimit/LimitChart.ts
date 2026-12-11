import type { EChartsType, SeriesOption } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { axisTooltip, cartesianOption, lineSeries, scatterSeries, valueAxis } from '../../../ui/chartOptions.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { legendAbove, plotMargin } from '../chrome/plot.js';

declare const React: typeof import('react');

export type LimitRow = { cluster: number; opticalThicknessNm: number; amotchkinaPercent: number;
    willeyPercent: number; willeyExtrapolated: boolean };
export type Marker = { opticalThicknessNm: number; reflectancePercent: number };
export type LimitResult = { rInfinityPercent: number; rows: LimitRow[]; willeyExtrapolated: boolean; currentDesign: Marker | null };
type ChartProps = { c: Palette; t: typeof en; result: LimitResult; target: number | null };

export function limitOption({ c, t, result, target }: ChartProps, colors: Record<string, string>) {
    const words = t.antireflectionLimit;
    const marker = result.currentDesign;
    const x = result.rows.map(row => row.opticalThicknessNm);
    const series: SeriesOption[] = [
        lineSeries({ name: words.amotchkina, x, y: result.rows.map(row => row.amotchkinaPercent),
            color: colors.amotchkina, symbol: x.length === 1 ? 'circle' : 'none' }),
        lineSeries({ name: words.willey, x, y: result.rows.map(row => row.willeyPercent),
            color: colors.willey, symbol: x.length === 1 ? 'circle' : 'none' }),
    ];
    const span = [0, Math.max(x[x.length - 1]!, marker?.opticalThicknessNm ?? 0)];
    series.push(lineSeries({ name: 'R∞', x: span, y: [result.rInfinityPercent, result.rInfinityPercent],
        color: colors.amotchkina, dash: 'dot', width: 1 }));
    if (target != null) series.push(lineSeries({ name: words.targetLine, x: span, y: [target, target],
        color: c.textDim, dash: 'dash', width: 1 }));
    if (marker) series.push(scatterSeries({ name: words.currentDesign, x: [marker.opticalThicknessNm],
        y: [marker.reflectancePercent], color: c.success, symbol: 'diamond', symbolSize: 10 }));
    const axis = { color: c.text, gridColor: c.border };
    return cartesianOption({
        colors: c, grid: plotMargin(), fileName: 'antireflection-limit', legend: legendAbove({ color: c.text }),
        tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
        xAxis: valueAxis({ ...axis, min: 0, name: words.opticalThickness + ' (' + t.units.nm + ')' }),
        yAxis: valueAxis({ ...axis, position: 'left', scale: true, name: words.meanReflectance + ' (%)' }),
        series,
    });
}

export function LimitChart(props: ChartProps) {
    const divRef = React.useRef<HTMLDivElement>(null);
    const chartRef = React.useRef<EChartsType | null>(null);
    const colors = useAnalysisColors('antireflectionLimit');
    React.useEffect(() => { drawChart(divRef.current, chartRef, limitOption(props, colors)); });
    useChartTeardown(divRef, chartRef);
    return React.createElement('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
