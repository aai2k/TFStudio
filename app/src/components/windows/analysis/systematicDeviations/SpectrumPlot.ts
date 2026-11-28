import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
type FigureArgs = Parameters<typeof buildSpectrumOption>;
type Props = { baseline: FigureArgs[0]; deviated: FigureArgs[1] } & Omit<FigureArgs[2], 'colors'>;

import { buildSpectrumOption } from './spectrumFigure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';

const { createElement: h, useEffect, useRef } = React;

export function SpectrumPlot({ baseline, deviated, channel, showBaseline, c, lambdaAxis, sd }: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType>(null);
    const colors = useAnalysisColors('systematicDeviations');
    useEffect(() => { drawChart(divRef.current, chartRef,
        buildSpectrumOption(baseline, deviated, { channel, showBaseline, colors, c, lambdaAxis, sd })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
