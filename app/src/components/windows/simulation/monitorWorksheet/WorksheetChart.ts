import { buildWorksheetOption, ZOOM_ID } from './figure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';

import type { RefObject } from 'react';
import type { EChartsType } from 'echarts';
import type { Side } from '../../../../backend/types/Side.js';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { ChartRow } from './figure.js';
declare const React: typeof import('react');
type Args = Parameters<typeof buildWorksheetOption>[0];
const { createElement: h, useLayoutEffect, useRef } = React;

// Where along the run the chart is currently scrolled to, as a percentage of
// the whole. ECharts keeps these up to date as the scrollbar is dragged.
function currentWindow(chart: EChartsType | null) {
    if (!chart || chart.isDisposed?.()) return null;
    const option = chart.getOption() as { dataZoom?: { id?: string; start?: number; end?: number }[] };
    const zoom = (option?.dataZoom || []).find(item => item.id === ZOOM_ID);
    return zoom ? { start: zoom.start, end: zoom.end } : null;
}

/**
 * Applying a new option resets the scrollbar to the opening window, which would
 * throw the view back to the first layer every time a wavelength is typed. The
 * position is carried across instead, and given up only when the run itself
 * changes sides or length, or the window size changes.
 *
 * `chartRef`, when the window passes one, holds the chart so the window's
 * export can save its picture.
 */
export function WorksheetChart({ rows, c, t, side, layersInView, chartRef: sharedRef }: { rows: ChartRow[]; c: Palette; t: typeof en; side: Side; layersInView: number; chartRef?: RefObject<EChartsType | null> }) {
    const divRef = useRef<HTMLDivElement | null>(null);
    const ownRef = useRef<EChartsType | null>(null);
    const chartRef = sharedRef || ownRef;
    const shapeRef = useRef<string | null>(null);
    const colors = useAnalysisColors('monitorWorksheet') as NonNullable<Args['colors']>;
    useChartTeardown(divRef, chartRef);
    // Depends on the actual chart inputs: a render caused by anything else
    // must not rebuild and re-diff the option.
    useLayoutEffect(() => {
        const shape = `${side}:${rows.length}:${layersInView}`;
        const kept = shapeRef.current === shape ? currentWindow(chartRef.current) : null;
        drawChart(divRef.current, chartRef, buildWorksheetOption({ rows, c, t, layersInView, colors }), {
            onDraw(chart) {
                shapeRef.current = shape;
                if (kept) chart.dispatchAction({ type: 'dataZoom', dataZoomId: ZOOM_ID, ...kept });
            },
        });
    }, [rows, side, layersInView, colors, c, t]);
    return h('div', { ref: divRef, style: { width: '100%', height: '100%' } });
}
