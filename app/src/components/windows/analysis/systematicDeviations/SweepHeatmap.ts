import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
type FigureArgs = Parameters<typeof buildSweepOption>;
type Props = { sweepData: FigureArgs[0]; channel: FigureArgs[1]; c: FigureArgs[2] } & FigureArgs[3];

import { buildSweepOption } from './sweepFigure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';

const { createElement: h, useEffect, useRef } = React;

export function SweepHeatmap({ sweepData, channel, c, paramName, lambdaAxis, units }: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    useEffect(() => { drawChart(divRef.current, chartRef, buildSweepOption(sweepData, channel, {
        text: c.text, border: c.border, panel: c.panel, bg: c.bg,
    }, { paramName, lambdaAxis, units })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
