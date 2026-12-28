import { expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import { axisTooltip, cartesianOption, lineSeries } from './chartOptions.js';

it.each(['Light', 'Charcoal'])('uses the %s plot palette for both crosshair lines', name => {
    const palette = getPalette(name);
    const option = cartesianOption({ colors: palette, tooltip: axisTooltip() });
    expect(option.tooltip).toMatchObject({
        axisPointer: {
            lineStyle: { color: palette.text, opacity: 0.5 },
            crossStyle: { color: palette.text, opacity: 0.5 },
        },
    });
});

it('moves the crosshair without repainting plain curves and keeps visible points interactive', () => {
    const line = lineSeries({ data: [[0, 0], [1, 1]] });
    const plot = cartesianOption({ series: [line], fileName: 'spectrum' });
    expect(plot.toolbox).toMatchObject({ right: 8, top: 6, zlevel: 1 });
    expect(plot.axisPointer).toMatchObject({ zlevel: 1, triggerEmphasis: false });
    expect(plot.tooltip).toMatchObject({ trigger: 'axis', axisPointer: { type: 'cross' } });
    const points = lineSeries({ symbol: 'circle', data: [[1, 1]] });
    expect(cartesianOption({ series: [line, points] }).axisPointer).toBeUndefined();
    expect(cartesianOption({ series: [line], tooltip: { show: false } }).axisPointer).toBeUndefined();
});

it('renders each legend sample with the same stroke pattern as its curve', () => {
    const curves = [
        { name: 'Solid', dash: 'solid', color: '#137b80' },
        { name: 'Dashed', dash: 'dash', color: '#245a97' },
        { name: 'Dotted', dash: 'dot', color: '#864031' },
    ];
    const canvasContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const chart = window.echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    try {
        chart.setOption(cartesianOption({
            legend: { show: true }, xAxis: { type: 'value' }, yAxis: { type: 'value' },
            series: curves.map(curve => lineSeries({ ...curve, x: [1, 2], y: [3, 4] })),
            extra: { animation: false },
        }));
        const svg = new DOMParser().parseFromString(chart.renderToSVGString(), 'image/svg+xml');
        const patterns = curves.map(({ color }) => {
            const strokes = svg.querySelectorAll(`path[stroke="${color}"]`);
            expect(strokes).toHaveLength(2); // The plotted line and its legend sample.
            const pattern = strokes.item(0).getAttribute('stroke-dasharray');
            expect(strokes.item(1).getAttribute('stroke-dasharray')).toBe(pattern);
            return pattern;
        });
        expect(patterns[0]).toBeNull();
        expect(new Set(patterns).size).toBe(3);
    } finally {
        chart.dispose();
        canvasContext.mockRestore();
    }
});
