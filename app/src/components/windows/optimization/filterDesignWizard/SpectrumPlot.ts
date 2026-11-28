import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { axisTooltip, cartesianOption, lineSeries, valueAxis } from '../../../ui/chartOptions.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type { WizardParams } from './model.js';
import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
export type Curve = { empty?: boolean; x: number[]; transmittance: number[]; layerCount?: number };
type LevelLine = { x0: number; x1: number; y: number; color: string };
type Target = { lambda: number; target: number };
const { createElement: h, useEffect, useRef } = React;

// JS: src/components/windows/optimization/filterDesignWizard/SpectrumPlot.js
/**
 * Floor of the logarithmic axis, in percent. Two decades below the stop level
 * the user specified, so the rejection edge the whole design turns on is
 * visible and the noise far below it is not.
 */
function logFloor(stopLevel: number) {
    return Math.max(1e-8, (stopLevel > 0 ? stopLevel : 0.1) / 100);
}

// JS: src/components/windows/optimization/filterDesignWizard/SpectrumPlot.js
/** The target points, as a scatter series of crosses over the curve. */
function targetSeries(targetPoints: Target[], floor: number, name: string) {
    return {
        type: 'scatter' as const, name, symbol: 'diamond', symbolSize: 7,
        itemStyle: { color: '#ffb300' }, z: 5, silent: true,
        data: targetPoints.map(pt => [pt.lambda, Math.max(pt.target, floor)]),
    };
}

/**
 * Draws a curve the backend computed (`filterCurve`): `curve` is `{ x, transmittance }` in percent,
 * `{ empty: true }` for nothing to draw, or null while it is not known, when the last drawing stays.
 */
export function SpectrumPlot({
    curve, failed = false, p, c, height = 280,
    levelLines = [], lambdaAxis, logAxis = false, targetPoints = null, targetName = '',
}: { curve: Curve | null; failed?: boolean; p: WizardParams; c: Palette; height?: number; levelLines?: LevelLine[]; lambdaAxis?: string; logAxis?: boolean; targetPoints?: Target[] | null; targetName?: string }) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    useEffect(() => {
        if (failed) { chartRef.current?.clear?.(); return; }
        if (!curve || curve.empty) return;
        const floor = logFloor(p.stopLevel);
        // A log axis cannot carry a zero, and a lossless stopband reaches values
        // no instrument would resolve, so the curve is clamped to the floor.
        const y = logAxis ? curve.transmittance.map(v => Math.max(v, floor)) : curve.transmittance;
        const series = lineSeries({ x: curve.x, y, name: 'T', color: '#4fc3f7', width: 1.7 });
        series.markLine = {
            silent: true, symbol: 'none', label: { show: false },
            data: [
                { xAxis: p.lambda0_nm, lineStyle: { color: c.textDim, width: 1, type: 'dotted' } },
                ...levelLines.map(line => [
                    { coord: [line.x0, line.y], lineStyle: { color: line.color, width: 2 } },
                    { coord: [line.x1, line.y] },
                ] as [{ coord: number[]; lineStyle: { color: string; width: number } }, { coord: number[] }]),
            ],
        };
        const all = targetPoints?.length ? [series, targetSeries(targetPoints, floor, targetName)] : [series];
        drawChart(divRef.current, chartRef, cartesianOption({
            colors: c,
            grid: { left: 52, right: 12, top: 8, bottom: 36 },
            tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
            // Pinned to the sampled range so the curve fills the frame whatever
            // else is plotted over it.
            xAxis: valueAxis({ name: lambdaAxis, color: c.text, gridColor: c.border, nameGap: 26,
                min: curve.x[0], max: curve.x[curve.x.length - 1], wavelength: true }),
            yAxis: logAxis
                ? { ...valueAxis({ name: '%', color: c.text, gridColor: c.border, nameGap: 38 }), type: 'log', min: floor, max: 100 }
                : valueAxis({ name: '%', color: c.text, gridColor: c.border, min: 0, max: 100, interval: 10, nameGap: 30 }),
            series: all,
        }));
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height } });
}
