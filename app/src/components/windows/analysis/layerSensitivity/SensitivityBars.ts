import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { buildSensitivityOption } from './figure.js';
import type { SensitivityFigure } from './figure.js';
import type { EChartsType } from 'echarts';

declare const React: typeof import('react');

const { createElement: h, useEffect, useRef } = React;

export function SensitivityBars(props: Omit<SensitivityFigure, 'colors'>) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const colors = useAnalysisColors('layerSensitivity');
    useEffect(() => { drawChart(divRef.current, chartRef, buildSensitivityOption({ ...props, colors })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
