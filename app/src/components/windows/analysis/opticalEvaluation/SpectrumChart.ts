import { BandDrag } from './BandDrag.js';
import type { BandMark, WavelengthBand } from './bandMeasurements.js';
import { buildEditableTargetGeometry } from '../../../../utils/physics/spectrumTargets.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { RetainedViewContext } from '../../../ui/RetainedView.js';
import { TargetEditorOverlay } from '../../../ui/TargetEditorOverlay.js';
import { buildChartOption, curveColorFor, readableTargets } from './model.js';
import { optionWavelengthRuling, wavelengthViewRuling } from './wavelengthZoom.js';
import { logAxisZoomTicks } from './yScale.js';
import { plotMargin } from '../chrome/plot.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import type { EChartsType } from 'echarts';
import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { createTargetOperands, editTargetOperands, deleteTargetOperand } from './model.js';

declare const React: typeof import('react');
declare const echarts: typeof import('echarts');
type Options = Parameters<typeof buildChartOption>[0];
type Props = Omit<Options, 'targetsVisible' | 'curveColors' | 'paperColor' | 'bgColor' | 'gridColor' | 'textColor'> & {
    onMeasure?: () => void; onBand?: (band: WavelengthBand) => void; band?: WavelengthBand | null; marked?: BandMark | null;
    designId: string | number | null | undefined; showTargets: boolean; c: Palette; theme?: unknown;
    editCurve?: string; editPol?: string; editKind?: string;
    onCreateTarget: (line: Parameters<typeof createTargetOperands>[0]['line']) => void;
    onEditTarget: (meta: Parameters<typeof editTargetOperands>[0]['meta'], coords: Parameters<typeof editTargetOperands>[0]['coords']) => void;
    onDeleteTarget: (id: Parameters<typeof deleteTargetOperand>[1]) => void };
type WavelengthAxis = NonNullable<Parameters<typeof wavelengthViewRuling>[0]>;
type LogAxis = { type?: string; interval?: number; axisLabel?: { formatter?: (value: number) => string } };
type Option = ReturnType<typeof buildChartOption>;

const { createElement: h, useCallback, useLayoutEffect, useMemo, useRef } = React;

const AXES = { xAxisIndex: 0, yAxisIndex: 0 };

// The wavelength axis after a zoom: the visible span, read back through the
// axes at the plot's left and right edges, ruled as the whole range is; the
// option's own ruling once the view is the whole range again. `appliedRef`
// holds what was last applied, null for the option's own.
function syncWavelengthRuling(chart: EChartsType, base: Option, afterRedraw: boolean, appliedRef: { current: string | null }) {
    const axis = base.xAxis as WavelengthAxis;
    const own = optionWavelengthRuling(axis);
    if (!own) return;
    const margin = plotMargin();
    const y = margin.top + 1;
    const left = chart.convertFromPixel(AXES, [margin.left, y])?.[0];
    const right = chart.convertFromPixel(AXES, [chart.getWidth() - margin.right, y])?.[0];
    const view = wavelengthViewRuling(axis, left!, right!);
    const key = view ? JSON.stringify(view) : null;
    const applied = afterRedraw ? null : appliedRef.current;
    if (key === applied) return;
    chart.setOption({ xAxis: view || own }, { notMerge: false, lazyUpdate: false });
    appliedRef.current = key;
}

function useSpectrumPlot(option: Option | null, yScale: Props['yScale'], live: boolean) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const optionRef = useRef<Option | null>(null);
    const yScaleRef = useRef(yScale);
    const zoomListenerRef = useRef<EChartsType | null>(null);
    const zoomRulingRef = useRef<number | null>(null);
    const xRulingRef = useRef<string | null>(null);
    yScaleRef.current = yScale;
    // The ruling in the option is chosen for the whole span. After a rectangle
    // zoom the axis shows a fraction of it, and ECharts keeps the spacing it was
    // given, so the visible span is read back through the axes and ruled
    // afresh; once the view returns to the full span the option's own ruling is
    // put back. Applied by merge, which is what keeps the zoom alive. A redraw
    // carries the option's ruling, so after one the check starts from there.
    const syncZoomRuling = useCallback((afterRedraw: boolean) => {
        const chart = chartRef.current;
        const base = optionRef.current;
        if (!chart || chart.isDisposed?.() || !base) return;
        syncWavelengthRuling(chart, base, afterRedraw, xRulingRef);
        const axis = base.yAxis as LogAxis;
        if (axis?.type !== 'log') return;
        const margin = plotMargin();
        const x = margin.left + 1;
        const top = chart.convertFromPixel(AXES, [x, margin.top]);
        const bottom = chart.convertFromPixel(AXES, [x, chart.getHeight() - margin.bottom]);
        const ticks = logAxisZoomTicks(yScaleRef.current, bottom?.[1]!, top?.[1]!);
        const wanted = ticks && ticks.interval !== axis.interval ? ticks : null;
        const applied = afterRedraw ? null : zoomRulingRef.current;
        if ((wanted?.interval ?? null) === applied) return;
        chart.setOption({
            yAxis: wanted || {
                interval: axis.interval,
                axisLabel: { formatter: axis.axisLabel!.formatter },
            },
        }, { notMerge: false, lazyUpdate: false });
        zoomRulingRef.current = wanted?.interval ?? null;
    }, []);

    useChartTeardown(divRef, chartRef, undefined, live);
    // Apply the spectrum before the browser can paint the new table cells.
    useLayoutEffect(() => {
        const chart = chartRef.current;
        if (!option || (chart && optionRef.current === option)) return;
        drawChart(divRef.current, chartRef, option, {
            mergeSeriesOnly: true,
            onDraw(drawn) {
                optionRef.current = option;
                if (zoomListenerRef.current !== drawn) {
                    drawn.on('datazoom', () => syncZoomRuling(false));
                    zoomListenerRef.current = drawn;
                }
                syncZoomRuling(true);
            },
        });
    });
    return { divRef, chartRef };
}

export function SpectrumChart(props: Props) {
    const {
        data, designId, showCurves, targets, showTargets, c,
        editMode = false, editTool = 'draw', editCurve = 'R', lamRange, yRange, yScale,
        spectralUnit = 'nm', overlays, materialBands, spectralTitles, curveLabels, legendNames,
    } = props;
    const curveColors = useAnalysisColors('opticalEvaluation');
    const colors = useMemo(() => ({
        bgColor: c.bg || '#1e1e1e', paperColor: c.panel || '#252526',
        gridColor: c.border || '#3a3a3a', textColor: c.text || '#cccccc',
    }), [c.bg, c.panel, c.border, c.text]);
    const retained = React.useContext(RetainedViewContext);
    const option = useMemo(() => buildChartOption({
        data, showCurves, targets, targetsVisible: showTargets || editMode,
        overlays, curveColors, ...colors, editMode, editTool, yRange, yScale,
        spectralUnit, lamRange, materialBands, spectralTitles, curveLabels, legendNames,
    }), [data, showCurves, targets, showTargets, overlays, curveColors, colors, editMode, editTool, yRange,
        yScale, spectralUnit, lamRange, materialBands, spectralTitles, curveLabels, legendNames]);
    // The editor offers the targets the plot can draw in the chosen unit, so
    // nothing can be picked up or drawn that vanishes when editing ends.
    const editableGeometry = useMemo(
        () => editMode ? buildEditableTargetGeometry(readableTargets(targets, yScale), lamRange) : [],
        [editMode, targets, yScale, lamRange],
    );
    const { divRef, chartRef } = useSpectrumPlot(retained ? null : option, yScale, editMode || !!props.onBand);

    if (typeof echarts === 'undefined') return h('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: c.textDim },
    }, 'ECharts not loaded — check index.html');

    return h('div', { onContextMenu: event => {
        if (!retained && props.onMeasure && !event.shiftKey) { event.preventDefault(); props.onMeasure(); }
    }, style: { position: 'relative', width: '100%', height: '100%', minHeight: 200, overflow: 'hidden' } },
        h('div', { ref: divRef, style: { position: 'absolute', inset: 0 } }),
        !retained && props.onBand && h(BandDrag, { chartRef, onBand: props.onBand, color: c.accent, range: lamRange,
            band: props.band, marked: props.marked, yScale }),
        h(TargetEditorOverlay, {
            key: designId, chartRef,
            geometry: editableGeometry,
            enabled: editMode,
            tool: editTool,
            drawColor: curveColorFor(editCurve, curveColors),
            handleFill: colors.paperColor,
            onCreate: props.onCreateTarget as ComponentProps<typeof TargetEditorOverlay>['onCreate'],
            onEdit: props.onEditTarget as ComponentProps<typeof TargetEditorOverlay>['onEdit'],
            onDelete: props.onDeleteTarget,
        }),
    );
}
