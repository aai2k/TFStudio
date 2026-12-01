import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import { disposeChart, drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { axisTooltip, cartesianOption, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { legendAbove, plotMargin } from '../chrome/plot.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { monteCarloPlotX, monteCarloViewAxis, monteCarloViewLabel, monteCarloViewPayload } from './viewModel.js';
import type { EChartsType } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { trialCurveRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import type en from '../../../../constants/locales/en.js';
import type { CompletedMonteCarloView, MonteCarloTrial, MonteCarloViewSpread, RunResult } from './monteCarloTypes.js';
declare const React: typeof import('react');
type Curve = { lambda: number[]; values: number[]; design: number[] };
type Inputs = ReturnType<typeof trialCurveRequest<SavedDesign>>;
type ViewTrial = Pick<MonteCarloViewSpread, 'x' | 'theory' | 'layerBounds' | 'xUnit' | 'axisRefNm' | 'referenceNm'> & { values: (number | null)[] };
type Props = { inputs: Inputs | null; c: Palette; t: typeof en; name: string; designName: string; lambdaAxis: string;
    selectedView?: CompletedMonteCarloView; snapshot?: RunResult['snapshot']; record?: MonteCarloTrial | null };

const { createElement: h, useEffect, useMemo, useRef } = React;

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

function buildViewTrialOption({ completed, curve, name, color, c, t }: {
    completed: CompletedMonteCarloView; curve: ViewTrial; name: string; color: string; c: Palette; t: typeof en;
}) {
    const { view } = completed;
    const x = monteCarloPlotX(view, curve.x);
    const axis = monteCarloViewAxis(view, t, curve);
    const nominalName = t.errorAnalysis.chartTheoretical(monteCarloViewLabel(view, t));
    const nominal = lineSeries({ x, y: curve.theory, name: nominalName, color: c.textDim, width: 1.5, dash: 'dash' });
    const reference = view.kind === 'delay' ? (view.quantity === 'phase' ? curve.referenceNm : view.referenceNm) : undefined;
    const lines = curve.layerBounds || (reference != null && reference >= x[0]! && reference <= x.at(-1)! ? [reference] : []);
    if (lines.length) nominal.markLine = {
        silent: true, symbol: 'none', label: { show: false },
        lineStyle: { color: c.textDim, width: 1, opacity: 0.45, type: 'dotted' },
        data: lines.map(xAxis => ({ xAxis })),
    };
    return cartesianOption({
        colors: { background: c.bg, paper: c.panel, grid: c.border, text: c.text },
        grid: plotMargin(),
        legend: legendAbove({ color: c.text }),
        fileName: 'montecarlo_trial',
        tooltip: axisTooltip({ colors: c, valueSuffix: ` ${axis.yUnit}` }),
        xAxis: valueAxis({ name: axis.xLabel, color: c.text, gridColor: c.border, wavelength: view.kind !== 'field' }),
        yAxis: valueAxis({
            name: axis.yLabel, color: c.text, gridColor: c.border,
            min: completed.yRange?.[0] ?? axis.min, max: completed.yRange?.[1] ?? undefined,
            scale: axis.min == null, splitNumber: 10,
        }),
        series: [lineSeries({ x, y: curve.values, name, color, width: 2 }), nominal],
    });
}

/**
 * The curve of the trial selected beside the design's own, computed on the
 * backend from the run's original inputs and the trial's record.
 * The last curves stay drawn while the next are computed.
 */
export function TrialPlot({ inputs, c, t, name, designName, lambdaAxis, selectedView, snapshot, record }: Props) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const colors = useAnalysisColors('errorAnalysis') || ANALYSIS_DEFAULTS.errorAnalysis.colors;
    const fieldColors = useAnalysisColors('eFieldEvaluation');
    const delayColors = useAnalysisColors('gdGddEvaluation');
    const viewInputs = useMemo(() => selectedView && snapshot && record
        ? { ...monteCarloViewPayload(snapshot, selectedView.view, selectedView.environment.id), record }
        : null, [selectedView?.view, selectedView?.environment.id, snapshot, record]); // eslint-disable-line react-hooks/exhaustive-deps
    const legacyPlot = !selectedView && !snapshot?.options.samplesOnly;
    const legacy = useAnalysisEvaluation<Curve, Inputs | null>(legacyPlot && !!inputs, 'trialCurve', inputs);
    const evaluated = useAnalysisEvaluation<ViewTrial, typeof viewInputs>(!!viewInputs, 'monteCarloTrialView', viewInputs);
    useEffect(() => {
        if (selectedView && evaluated.data && evaluated.payload === viewInputs) {
            const { view } = selectedView;
            const color = (view.kind === 'spectrum' ? colors[view.char]
                : view.kind === 'field' ? fieldColors[view.polarization] : delayColors.curve) ?? c.accent;
            drawChart(divRef.current, chartRef, buildViewTrialOption({ completed: selectedView, curve: evaluated.data, name, color, c, t }));
            return;
        }
        if (legacyPlot && legacy.data && legacy.payload === inputs) {
            const color = colors[String(inputs?.options.char)] || colors.A;
            drawChart(divRef.current, chartRef, buildTrialOption({ curve: legacy.data, name, designName, color, c, lambdaAxis }));
            return;
        }
        disposeChart(divRef.current, chartRef);
    });
    useChartTeardown(divRef, chartRef);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
