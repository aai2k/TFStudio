import { disposeChart, setChartOption } from '../../../ui/plotSurface.js';
import { cartesianOption, horizontalLegend, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
type Colors = { bg: string; border: string; text: string; textDim: string };
type IndexOptions = { sourceRange?: number[]; wavelengths: number[]; n: number[]; k: number[]; hasK: boolean; c: Colors; xLabel: string; nLabel?: string; kLabel?: string };
type ResidualOptions = { wavelength: number[]; nResidual: number[]; kResidual: number[]; c: Colors; xLabel: string; yLabel: string };

// The axis spans the data's own wavelength range, so a material stated from
// 361.2 nm starts its plot there; ticks fall on readable values inside. The
// data need not be sorted, and a single wavelength gets a 1 nm margin.
function wavelengthAxis(wavelengths: number[], c: Colors, name: string) {
    const values = (wavelengths || []).filter(Number.isFinite);
    let min, max;
    if (values.length) {
        min = Math.min(...values);
        max = Math.max(...values);
        if (min === max) { min -= 1; max += 1; }
    }
    return valueAxis({ name, color: c.textDim, gridColor: c.border, nameGap: 25, min, max, wavelength: true });
}

export function clearMaterialChart(element: HTMLElement | null) {
    if (element) disposeChart(element);
}

export function buildIndexOption({ sourceRange, wavelengths, n, k, hasK, c, xLabel, nLabel = 'n', kLabel = 'k' }: IndexOptions) {
    const series = [lineSeries({ x: wavelengths, y: n, name: nLabel, color: '#5dade2', width: 2 })];
    if (sourceRange && wavelengths.length) {
        const [low, high] = sourceRange;
        const data = [];
        if (wavelengths[0]! < low!) data.push([{ xAxis: wavelengths[0] }, { xAxis: low }]);
        if (wavelengths.at(-1)! > high!) data.push([{ xAxis: high }, { xAxis: wavelengths.at(-1) }]);
        Object.assign(series[0]!, { markArea: { silent: true, itemStyle: { color: '#e6a23c', opacity: 0.15 }, data } });
    }
    if (hasK) series.push(lineSeries({
        x: wavelengths, y: k, name: kLabel, color: '#e74c3c', width: 1.5, dash: 'dash', yAxisIndex: 1,
    }));
    return cartesianOption({
        colors: { background: c.bg, paper: c.bg, grid: c.border, text: c.text },
        grid: { left: 48, right: hasK ? 48 : 12, top: 24, bottom: 32 },
        legend: horizontalLegend({ color: c.text, top: 0 }),
        xAxis: wavelengthAxis(wavelengths, c, xLabel),
        yAxis: [
            valueAxis({ name: nLabel, color: '#5dade2', gridColor: c.border, scale: true, nameGap: 28 }),
            ...(hasK ? [valueAxis({ name: kLabel, color: '#e74c3c', gridColor: c.border, scale: true, position: 'right', splitLine: false, nameGap: 28 })] : []),
        ],
        series,
    });
}

export function drawIndexChart(element: HTMLElement | null, options: IndexOptions) {
    if (!element) return;
    setChartOption(element, buildIndexOption(options));
}

export function drawResidualChart(element: HTMLElement | null, { wavelength, nResidual, kResidual, c, xLabel, yLabel }: ResidualOptions) {
    if (!element) return;
    setChartOption(element, cartesianOption({
        colors: { background: c.bg, paper: c.bg, grid: c.border, text: c.text },
        grid: { left: 52, right: 12, top: 24, bottom: 28 },
        legend: horizontalLegend({ color: c.text, top: 0 }),
        xAxis: wavelengthAxis(wavelength, c, xLabel),
        yAxis: valueAxis({ name: yLabel, color: c.textDim, gridColor: c.border, scale: true, nameGap: 34 }),
        series: [
            lineSeries({ x: wavelength, y: nResidual, name: 'Δn', color: '#5dade2', width: 1.5, symbol: 'circle', symbolSize: 3 }),
            lineSeries({ x: wavelength, y: kResidual, name: 'Δk', color: '#e74c3c', width: 1.2, symbol: 'circle', symbolSize: 3 }),
        ],
    }));
}
