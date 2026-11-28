import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { cartesianOption, formatChartReadout, itemTooltip, valueAxis } from '../../../ui/chartOptions.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { legendAbove, materialBarSeries, plotMargin } from '../chrome/plot.js';
import { rowValue } from './thicknessModel.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { EChartsType } from 'echarts';
import type { PaletteSeed } from '../../../../constants/colorPalettes.js';
import type { ThicknessRow } from './thicknessModel.ts';
declare const React: typeof import('react');
type Props = { rows: ThicknessRow[]; unit: string; matColorMap: Record<string, string>; c: PaletteSeed; xTitle: string; yTitle: string; valueSuffix?: string; colors?: Record<string, string> };

const { createElement: h, useEffect, useRef } = React;

export function buildThicknessOption({
    rows, unit, matColorMap, c, xTitle, yTitle, valueSuffix = '',
    colors = ANALYSIS_DEFAULTS.layerThicknesses.colors,
}: Props) {
    if (!rows?.length) return { series: [] };
    const text = c.text || '#cccccc';
    const gridColor = c.border || '#3a3a3a';
    const labels = rows.map(row => String(row.layerNumber));
    const series = materialBarSeries(rows, row => rowValue(row, unit),
        { matColorMap, gridColor, fallback: colors.fallback });
    return cartesianOption({
        colors: c,
        grid: plotMargin(),
        fileName: 'layer_thicknesses',
        legend: series.length > 1 ? legendAbove({ color: text }) : { show: false },
        tooltip: {
            ...itemTooltip(c),
            formatter: params => {
                const item = params as { dataIndex: number; marker: string; seriesName: string; value: number };
                return [
                    `${xTitle} ${labels[item.dataIndex]}`,
                    `${item.marker}${item.seriesName}&nbsp;&nbsp;<b>${
                        formatChartReadout(item.value)}${valueSuffix}</b>`,
                ].join('<br/>');
            },
        },
        xAxis: {
            type: 'category', data: labels, name: xTitle, nameLocation: 'middle', nameGap: 30,
            nameTextStyle: { color: text, fontSize: 11 },
            axisLine: { lineStyle: { color: text } },
            axisLabel: {
                color: text, fontSize: 10,
                // Every bar is labelled while they fit; past that ECharts thins
                // the labels itself.
                ...(labels.length <= 30 ? { interval: 0 } : {}),
            },
        },
        yAxis: valueAxis({ name: yTitle, color: text, gridColor, min: 0 }),
        series,
    });
}

export function ThicknessChart(props: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    const colors = useAnalysisColors('layerThicknesses');
    useEffect(() => { drawChart(divRef.current, chartRef, buildThicknessOption({ ...props, colors })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
