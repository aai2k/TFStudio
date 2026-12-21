import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
type FigureArgs = Parameters<typeof buildSweepOption>;
type Props = { sweepData: FigureArgs[0]; channel: FigureArgs[1]; c: FigureArgs[2] } & FigureArgs[3];

import { buildSweepOption } from './sweepFigure.js';
import { drawChart, useChartCleanup } from '../../../ui/plotSurface.js';
import { observeMapResize, scaleChart } from '../../../ui/mapResize.js';

const { createElement: h, useEffect, useRef } = React;

export function SweepHeatmap({ sweepData, channel, c, paramName, lambdaAxis, units }: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const visible = useChartCleanup(divRef, chartRef);
    useEffect(() => {
        const element = divRef.current;
        if (!element || !visible) return;
        let chart: EChartsType | null = null;
        const paint = () => {
            chart ??= drawChart(element, chartRef, buildSweepOption(sweepData, channel, {
                text: c.text, border: c.border, panel: c.panel, bg: c.bg,
            }, { paramName, lambdaAxis, units }));
            if (chart && (chart.getWidth() !== element.clientWidth || chart.getHeight() !== element.clientHeight)) {
                chart.resize();
            }
        };
        return observeMapResize(element, paint, () => scaleChart(chart, element));
    }, [visible, sweepData, channel, c, paramName, lambdaAxis, units]);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
