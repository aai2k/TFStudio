import {
    buildSpectraOption, spectraColors, stretchContextImage, syncContextImage,
} from './figure.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import { useWindowVisible } from '../../windowVisibility.js';
import type { EChartsType } from 'echarts';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
declare const echarts: typeof import('echarts');
type Data = Parameters<typeof buildSpectraOption>[0];
type Colors = { bg: string; panel: string; border: string; text: string; accent: string; textDim: string };

const { createElement: h, useCallback, useLayoutEffect, useRef } = React;

export function SpectraChart({ c, data, t }: { c: Colors; data: Data; t: typeof en }) {
    const divRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<EChartsType | null>(null);
    const settleRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const staleRef = useRef(false);
    const visible = useWindowVisible();
    // Keep the axes identical on a retry so a live curve preserves the zoom.
    const draw = useCallback(() => {
        const colors = spectraColors(c);
        const chart = drawChart(divRef.current, chartRef,
            buildSpectraOption(data, colors, t.processSim, t.spectralAxis.nm));
        staleRef.current = !chart;
        if (chart) syncContextImage(chart, data, colors);
    }, [data, c, t]);
    // A resize in progress stretches the haze bitmap so the drag stays fluid;
    // it is re-rasterized crisp once the size has settled. Rebuilding it per
    // resize event is exactly the cost the bitmap exists to avoid.
    useChartTeardown(divRef, chartRef, chart => {
        if (staleRef.current) return draw();
        stretchContextImage(chart);
        clearTimeout(settleRef.current);
        settleRef.current = setTimeout(() => syncContextImage(chart, data, spectraColors(c)), 150);
    });
    useLayoutEffect(() => {
        if (visible) draw();
        return () => clearTimeout(settleRef.current);
    }, [visible, draw]);
    if (typeof echarts === 'undefined') return h('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: c.textDim },
    }, 'ECharts not loaded');
    return h('div', { ref: divRef, style: { width: '100%', height: '100%', minHeight: 200 } });
}
