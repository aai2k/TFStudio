import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { disposeChart, drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { axisTooltip, cartesianOption, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { legendAbove, plotMargin } from '../chrome/plot.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { trialCurveRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
declare const React: typeof import('react');
type Curve = { lambda: number[]; values: number[]; design: number[] };
type Inputs = ReturnType<typeof trialCurveRequest<SavedDesign>>;
type Props = { inputs: Inputs | null; c: Palette; name: string; designName: string; lambdaAxis: string };

const { createElement: h, useEffect, useRef } = React;

const toPercent = (values: number[]) => Array.from(values, value => value * 100);

/**
 * ECharts option: one trial's curve `{ lambda, values, design }` in %, named
 * `name`, in `color`, and the design's own curve dashed beside it, named
 * `designName`.
 */
export function buildTrialOption({ curve, name, designName, color, c, lambdaAxis }: { curve: Curve; name: string; designName: string; color?: string; c: Palette; lambdaAxis: string }) {
    const colors = { background: c.bg, paper: c.panel, grid: c.border, text: c.text };
    return cartesianOption({
        colors,
        grid: plotMargin(),
        legend: legendAbove({ color: c.text }),
        fileName: 'montecarlo_trial',
        tooltip: axisTooltip({ colors: c, valueSuffix: '%' }),
        xAxis: valueAxis({ name: lambdaAxis, color: c.text, gridColor: c.border, wavelength: true }),
        yAxis: valueAxis({ name: '%', color: c.text, gridColor: c.border, min: 0, splitNumber: 10 }),
        series: [
            lineSeries({ x: curve.lambda, y: toPercent(curve.values), name, color, width: 2 }),
            lineSeries({ x: curve.lambda, y: toPercent(curve.design), name: designName, color: c.textDim, width: 1.5, dash: 'dash' }),
        ],
    });
}

/**
 * The curve of the trial selected beside the design's own, computed on the
 * backend from the run's original inputs and the trial's record.
 * The last curves stay drawn while the next are computed.
 */
export function TrialPlot({ inputs, c, name, designName, lambdaAxis }: Props) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const shown = useRef<{ curve: Curve; name: string } | null>(null);
    const colors = useAnalysisColors('errorAnalysis') || ANALYSIS_DEFAULTS.errorAnalysis.colors;
    const { data, payload } = useAnalysisEvaluation<Curve, Inputs | null>(!!inputs, 'trialCurve', inputs);
    if (data && payload === inputs) shown.current = { curve: data, name };
    useEffect(() => {
        const drawn = shown.current;
        if (!drawn) {
            disposeChart(divRef.current, chartRef);
            return;
        }
        const color = colors[String(inputs?.options.char)] || colors.A;
        drawChart(divRef.current, chartRef, buildTrialOption({ ...drawn, designName, color, c, lambdaAxis }));
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
