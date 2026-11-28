import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { buildOverlayOption } from './overlayFigure.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { EChartsType } from 'echarts';
declare const React: typeof import('react');
type Props = Omit<Parameters<typeof buildOverlayOption>[0], 'colors' | 'curve'> & { c: Palette; theme?: string };

const { createElement: h, useEffect, useRef } = React;

function chartColors(c: Palette) {
    return { bg: c.bg || '#1e1e1e', panel: c.panel || '#252526', grid: c.border || '#3a3a3a', text: c.text || '#cccccc' };
}

export function OverlayChart(props: Props) {
    const { spectrum, sets, char, weighting, c, minMaxMarks, title, lambdaAxis, labels, units } = props;
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const curve = useAnalysisColors('integralValues');
    useEffect(() => { drawChart(divRef.current, chartRef, buildOverlayOption({
        spectrum, sets, char, weighting, minMaxMarks, colors: chartColors(c), curve, title, lambdaAxis, labels, units,
    })); });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%', minHeight: 200 } });
}
