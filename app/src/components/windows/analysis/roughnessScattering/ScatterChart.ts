import { buildScatterOption } from './figure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type en from '../../../../constants/locales/en.js';
import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
type Option = Parameters<typeof buildScatterOption>[0];
type Props = Pick<Option, 'calc' | 'showCurves' | 'units' | 'c'> & { t: typeof en };

const { createElement: h, useEffect, useRef } = React;

export function ScatterChart({ calc, showCurves, units, c, t }: Props) {
    const rs = t.roughnessScattering;
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const colors = useAnalysisColors('roughnessScattering') as Option['colors'];
    useEffect(() => { drawChart(divRef.current, chartRef, buildScatterOption({
        calc, showCurves, units, colors, c, lambdaAxis: t.spectralAxis.lambdaShort,
        names: { ideal: rs.traceIdeal, specular: rs.traceSpecular, loss: rs.traceLoss },
        specularTitle: rs.axisSpecular,
    })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
