import {
    cartesianOption, formatChartNumber, formatChartReadout, niceTickInterval, tooltipContainer,
} from '../../../ui/chartOptions.js';
import { plotMargin } from '../chrome/plot.js';
import type { Channel, SweepResult } from './tableModel.js';
type CartesianArgs = NonNullable<Parameters<typeof cartesianOption>[0]>;
type Colors = NonNullable<CartesianArgs['colors']>;
type Interval = 'auto' | ((index: number, value: string) => boolean);

const COLOR_SCALES = {
    R: ['#1e1e1e', '#7a2222', '#d04545', '#fff5f5'],
    A: ['#1e1e1e', '#2a5a2a', '#4caf50', '#e8f5e8'],
    T: ['#1e1e1e', '#1a3a5a', '#4fc3f7', '#e8f4fc'],
};
const DATA_KEYS = { R: 'R2D', A: 'A2D', T: 'T2D' } as const;
const BAR_FONT = 9;
const BAR_GAP = 4;
const MAX_BAR_HEIGHT = 230;

function mapChannels(channel: Channel | 'all'): Channel[] {
    return channel === 'all' ? ['T', 'R', 'A'] : [channel];
}

export function sweepLayout(channel: Channel | 'all', chartHeight: number) {
    const channels = mapChannels(channel);
    const { top, bottom, left } = plotMargin();
    const gap = chartHeight * 0.03;
    const height = Math.max(1, (chartHeight - top - bottom - gap * (channels.length - 1)) / channels.length);
    const grid = channels.map((_, index) => ({
        left, right: 72, top: top + index * (height + gap), height,
    }));
    // Leave room for the caption above each bar and the same space below it.
    const itemHeight = Math.max(1, Math.min(MAX_BAR_HEIGHT, height - 2 * (BAR_FONT + BAR_GAP)));
    return { grid, visualMap: grid.map(row => ({ top: row.top, itemHeight })) };
}

function heatmapData(sweepData: SweepResult, channel: Channel) {
    const values = sweepData[DATA_KEYS[channel]];
    const data = [];
    for (let row = 0; row < sweepData.paramValues.length; row++) {
        for (let column = 0; column < sweepData.lambda.length; column++) {
            // Heatmaps use categorical cells. Numeric coordinates on value axes
            // collapse to zero-area points in ECharts and leave the canvas blank.
            data.push([column, row, values[row]![column]! * 100]);
        }
    }
    return data;
}

function categoryAxis({ data, name, colors, gridIndex, labels = true, labelInterval = 'auto' }: { data: number[]; name?: string; colors: Colors; gridIndex: number; labels?: boolean; labelInterval?: Interval }) {
    return {
        type: 'category', data, name, gridIndex,
        nameLocation: 'middle', nameGap: 28,
        nameTextStyle: { color: colors.text, fontSize: 11 },
        boundaryGap: true,
        axisLine: { show: true, lineStyle: { color: colors.text } },
        axisTick: { show: labels, interval: labelInterval },
        axisLabel: {
            show: labels, color: colors.text, fontSize: 10,
            hideOverlap: true, interval: labelInterval,
            formatter: (value: string) => formatChartNumber(value),
        },
        splitLine: { show: false },
    };
}

function wavelengthLabelInterval(_index: number, value: string) {
    const wavelength = Number(value);
    return Number.isFinite(wavelength) && Math.abs(wavelength / 50 - Math.round(wavelength / 50)) < 1e-7;
}

function parameterLabelInterval(data: number[]) {
    const first = Number(data[0]);
    const last = Number(data[data.length - 1]);
    const step = niceTickInterval(Math.abs(last - first), { targetTicks: 6 });
    return (index: number, value: string) => {
        if (index === 0 || index === data.length - 1) return true;
        const offset = (Number(value) - first) / step;
        return Number.isFinite(offset) && Math.abs(offset - Math.round(offset)) < 1e-7;
    };
}

function sweepTooltip(sweepData: SweepResult, colors: Colors, paramName: string, units: { nm: string }) {
    return {
        trigger: 'item', appendTo: tooltipContainer, confine: true,
        transitionDuration: 0, enterable: false, padding: [5, 7],
        backgroundColor: colors.paper || colors.panel,
        borderColor: colors.border,
        borderWidth: 1,
        textStyle: { color: colors.text, fontSize: 11, fontWeight: 'normal', lineHeight: 16 },
        formatter: ({ seriesName, value }: { seriesName: string; value: [number, number, number] }) => {
            const wavelength = sweepData.lambda[value[0]]!;
            const parameter = sweepData.paramValues[value[1]]!;
            return `${seriesName}<br/>λ: ${formatChartReadout(wavelength)} ${units.nm}`
                + `<br/>${paramName}: ${formatChartReadout(parameter)}`
                + `<br/>${formatChartReadout(value[2])}%`;
        },
    };
}

/**
 * `paramName` is the swept parameter's name in the UI language, `lambdaAxis` the
 * wavelength axis title, t.spectralAxis.lambdaShort, and `units` t.units.
 */
export function buildSweepOption(
    sweepData: SweepResult | null, channel: Channel | 'all', colors: Colors,
    { paramName, lambdaAxis, units }: { paramName: string; lambdaAxis: string; units: { nm: string } },
    chartHeight: number,
) {
    if (!sweepData?.lambda?.length) return { series: [] };
    const channels = mapChannels(channel);
    const count = channels.length;
    const layout = sweepLayout(channel, chartHeight);
    const xAxis = channels.map((_, index) => categoryAxis({
        data: sweepData.lambda,
        name: index === count - 1 ? lambdaAxis : undefined,
        colors, gridIndex: index, labels: index === count - 1,
        labelInterval: wavelengthLabelInterval,
    }));
    const yLabelInterval = parameterLabelInterval(sweepData.paramValues);
    const yAxis = channels.map((quantity, index) => categoryAxis({
        data: sweepData.paramValues,
        name: count > 1 ? quantity : paramName,
        colors, gridIndex: index, labelInterval: yLabelInterval,
    }));
    const series = channels.map((quantity, index) => ({
        name: quantity,
        type: 'heatmap',
        xAxisIndex: index,
        yAxisIndex: index,
        data: heatmapData(sweepData, quantity),
        progressive: 4000,
        animation: false,
        emphasis: { itemStyle: { borderColor: colors.text, borderWidth: 1 } },
    }));
    const visualMap = channels.map((quantity, index) => ({
        type: 'continuous', min: 0, max: 100, seriesIndex: index,
        orient: 'vertical', right: 6, padding: 0, textGap: BAR_GAP,
        itemWidth: 12, ...layout.visualMap[index],
        text: [`${quantity} (%)`, ''], textStyle: { color: colors.text, fontSize: BAR_FONT },
        inRange: { color: COLOR_SCALES[quantity] }, calculable: false,
    }));
    return cartesianOption({
        colors,
        grid: layout.grid,
        fileName: 'deviation_sweep',
        tooltip: sweepTooltip(sweepData, colors, paramName, units) as unknown as CartesianArgs['tooltip'],
        xAxis: xAxis as CartesianArgs['xAxis'],
        yAxis: yAxis as CartesianArgs['yAxis'],
        series: series as unknown as CartesianArgs['series'],
        visualMap: visualMap as CartesianArgs['visualMap'],
    });
}
