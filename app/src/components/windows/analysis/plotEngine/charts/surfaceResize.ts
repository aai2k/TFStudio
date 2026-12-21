import type { EChartsOption, EChartsType } from 'echarts';
import { observeMapResize, scaleChart } from '../../../../ui/mapResize.js';
import { plotMargin } from '../../chrome/plot.js';
import { trackSurfaceHover } from './surfaceHover.js';
import { DEFAULT_BAR_HEIGHT } from './surfaceOption.js';
import { surfaceLayout, surfaceView } from './surfaceView.js';

type PlotSize = { width: number; height: number; barHeight: number };
type Camera = { depth: boolean; moved: { current: boolean } };
type MapView = {
    camera: Camera | null;
    raster: boolean;
    onRange: (range: [number, number] | null) => void;
};

// What the bar cannot have: the grid's own top and bottom margins, plus the
// caption above the bar and the readout under it.
const BAR_INSET = plotMargin().top + plotMargin().bottom + 32;
// Quantised, so a size that settles a few pixels from where it was does not
// count as a change. Rounded down, so a bar never grows past its own plot.
const BAR_STEP = 40;

function plotSize(element: HTMLElement): PlotSize {
    const { clientWidth: width, clientHeight: height } = element;
    const available = height - BAR_INSET;
    const barHeight = available <= 0 ? DEFAULT_BAR_HEIGHT : Math.max(80, Math.floor(available / BAR_STEP) * BAR_STEP);
    return { width, height, barHeight };
}

// ECharts filters a 3D mesh in place. Replacing the whole option on each
// drag would also replace the camera with its starting pose. Only a raster
// heatmap needs a new image for a changed colour range.
export function trackHeatmapRange(chart: EChartsType | null, raster: boolean, update: (next: [number, number] | null) => void) {
    if (!raster || !chart || chart.isDisposed?.()) return undefined;
    const onSelect = (event: unknown) => {
        const picked = (event as { selected?: number[] } | null | undefined)?.selected;
        update(Array.isArray(picked) ? [picked[0]!, picked[1]!] : null);
    };
    chart.on('datarangeselected', onSelect);
    return () => { if (!chart.isDisposed?.()) chart.off('datarangeselected', onSelect); };
}

// Merge only the layout on resize. The live chart owns the selected range
// and, once the user has moved it, the camera. Restore fits the current pane.
function meshLayout(size: PlotSize, depth: boolean, moved: boolean) {
    const { grid3D, ...axes } = surfaceLayout(size, depth);
    const { viewControl: _camera, ...box } = grid3D;
    return {
        ...axes, grid3D: moved ? box : grid3D, visualMap: { itemHeight: size.barHeight },
    } as EChartsOption;
}

export function resizeSurface(chart: EChartsType, size: PlotSize, camera: Camera | null) {
    if (chart.getWidth() === size.width && chart.getHeight() === size.height) return;
    // ECharts consumes a pending layout in resize(). Applying it eagerly
    // would build and upload the mesh twice, once at each size.
    const layout = camera ? meshLayout(size, camera.depth, camera.moved.current)
        : { visualMap: { itemHeight: size.barHeight } };
    chart.setOption(layout, { lazyUpdate: true });
    chart.resize();
}

export function trackCamera(chart: EChartsType, moved: { current: boolean }, size: PlotSize, depth: boolean) {
    const home = surfaceView(size, depth).viewControl;
    // GL also emits camera changes after a resize or Restore. Only user
    // changes away from the fitted view should prevent subsequent refits.
    const change = (event: unknown) => {
        const { alpha, beta, center, distance } = event as typeof home;
        moved.current = alpha !== home.alpha || beta !== home.beta || distance !== home.distance
            || home.center.some((value, i) => value !== center[i]);
    };
    const restore = () => {
        moved.current = false;
        chart.setOption(meshLayout(size, depth, false));
    };
    chart.on('grid3dcamerachanged', change);
    chart.on('restore', restore);
    return () => {
        if (chart.isDisposed()) return;
        chart.off('grid3dcamerachanged', change);
        chart.off('restore', restore);
    };
}

function bindView(chart: EChartsType, size: PlotSize, { camera, raster, onRange }: MapView) {
    resizeSurface(chart, size, camera);
    if (!camera) return trackHeatmapRange(chart, raster, onRange);
    const stopCamera = trackCamera(chart, camera.moved, size, camera.depth);
    const stopHover = trackSurfaceHover(chart);
    return () => { stopCamera(); stopHover(); };
}

/** Draw the data once. Only the view and its Restore target depend on the pane size. */
export function observeSurface(element: HTMLElement, draw: (size: PlotSize) => EChartsType | null, view: MapView) {
    let chart: EChartsType | null = null;
    let unbind: (() => void) | undefined;
    const paint = () => {
        const size = plotSize(element);
        chart ??= draw(size);
        if (!chart) return;
        unbind?.();
        unbind = bindView(chart, size, view);
    };
    const stop = observeMapResize(element, paint, () => scaleChart(chart, element));
    return () => { stop(); unbind?.(); };
}
