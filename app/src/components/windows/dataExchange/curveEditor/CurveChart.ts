/**
 * The curve editor's plot, with the points draggable through the shared
 * target editor overlay. A dragged point keeps its wavelength and takes the
 * value it was dropped at.
 *
 * `yRange` is the left axis's range from the editor's Y fields. After each
 * draw, and after a zoom, the ends that axis was drawn with go to
 * `onAxisEnds`, for the fields to show while Auto is on.
 */
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { TargetEditorOverlay } from '../../../ui/TargetEditorOverlay.js';
import { curveChartOption, drawnAxisEnds, pointGeometry } from './chartModel.js';
import type { EChartsType } from 'echarts';
import type { ComponentProps } from 'react';
declare const React: typeof import('react');
type View = Parameters<typeof curveChartOption>[1];
type Props = { table: Parameters<typeof curveChartOption>[0]; backdrops: View['backdrops']; labels: View['labels']; dragOn: boolean;
    onDragPoint: ComponentProps<typeof TargetEditorOverlay>['onEdit']; yRange: View['yRange']; onAxisEnds: (ends: number[] | null) => void;
    c: { bg: string; panel: string; border: string; text: string; accent: string; error?: string } };

const { createElement: h, useEffect, useMemo, useRef } = React;

// Hands the axis ends to `onAxisEnds` when they differ from the last ones
// handed over, so a redraw that moves nothing sets no state.
function useAxisEndsReport(onAxisEnds: Props['onAxisEnds']) {
    const last = useRef<number[] | null | undefined>(undefined);
    const report = useRef<(chart: EChartsType) => void>(() => {});
    report.current = chart => {
        const ends = drawnAxisEnds(chart as unknown as Parameters<typeof drawnAxisEnds>[0]);
        if (String(ends) === String(last.current)) return;
        last.current = ends;
        onAxisEnds(ends);
    };
    return report;
}

export function CurveChart({ table, backdrops, labels, dragOn, onDragPoint, yRange, onAxisEnds, c }: Props) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const zoomWatched = useRef<EChartsType | null>(null);
    const colors = { background: c.bg, paper: c.panel, grid: c.border, text: c.text, accent: c.accent };
    const option = curveChartOption(table, {
        colors, backdrops, labels, dragOn, yRange, errorColor: c.error || '#ef5350',
    });
    const geometry = useMemo(() => (dragOn ? pointGeometry(table) : []), [dragOn, table]);
    const report = useAxisEndsReport(onAxisEnds);
    const onDraw = (chart: EChartsType) => {
        // A zoom moves the axis without a redraw.
        if (zoomWatched.current !== chart) {
            chart.on('datazoom', () => report.current(chart));
            zoomWatched.current = chart;
        }
        report.current(chart);
    };
    useEffect(() => { drawChart(divRef.current, chartRef, option, { onDraw }); });
    useChartTeardown(divRef, chartRef);
    return h('div', { style: { position: 'relative', width: '100%', height: '100%', minHeight: 160, overflow: 'hidden' } },
        h('div', { ref: divRef, style: { position: 'absolute', inset: 0 } }),
        h(TargetEditorOverlay, {
            chartRef, geometry: geometry as ComponentProps<typeof TargetEditorOverlay>['geometry'], enabled: dragOn, tool: 'move', handleFill: c.panel, onEdit: onDragPoint,
        }),
    );
}
