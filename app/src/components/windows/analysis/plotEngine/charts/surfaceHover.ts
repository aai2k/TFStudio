import type { EChartsType } from 'echarts';

// ECharts handles both hover directions. Its continuous scale always fades
// the limits, and GL has no per-point elements for its highlight action.
type Label = {
    style: { y: number }; states: { blur?: { style: { opacity: number } } };
    getBoundingRect(): { width: number };
};
type Shapes = {
    handleLabels: Label[];
    indicator: { invisible: boolean; y: number };
    indicatorLabel: { x: number; style: { y: number }; attr(key: string, value: number): void };
};
type Shader = { name: string };
type ShaderClass = { new(vertex: string, fragment: string): Shader; source(key: string): string };
type Material = {
    shader: Shader;
    attachShader(shader: Shader, keepStatus: boolean): void;
    get(key: string): number[] | undefined;
    set(key: string, value: number[]): void;
};
type Scale = { itemSize: [number, number]; getExtent(): [number, number] };
type ScaleView = { _shapes?: Shapes; _hovering?: boolean; _dragging?: boolean; _hideIndicator?(): void };
type Surface = { coordinateSystem: { getAxis(key: string): { dataToCoord(value: number): number } } };
// Keep renderer-specific access local. A redraw can replace the labels
// and the surface mesh while the chart stays mounted.
type Renderer = {
    getModel(): { getComponent(key: string): Scale; getSeriesByIndex(index: number): Surface };
    getViewOfComponentModel(scale: Scale): ScaleView;
    getViewOfSeriesModel(series: Surface): { groupGL?: { childAt(index: number): { material: Material } } };
};

function showLimits({ handleLabels, indicator, indicatorLabel }: Shapes) {
    let offset = 0;
    for (const label of handleLabels) {
        if (label.states.blur) label.states.blur.style.opacity = 1;
        if (!indicator.invisible && Math.abs(label.style.y - indicatorLabel.style.y) < 15) {
            offset = Math.min(offset, -label.getBoundingRect().width - 12);
        }
    }
    if (indicatorLabel.x !== offset) indicatorLabel.attr('x', offset);
}

// Shade by interpolated height so a steep face highlights even when no
// sampled vertex falls in the band. Keep the plot's own lighting and alpha.
const highlight = `
uniform vec2 tfHover;
void main() {
    shadeSurface();
    if (tfHover.y > 0.0) {
        float distanceFromBand = abs(v_WorldPosition.y - tfHover.x) / tfHover.y;
        float edge = smoothstep(0.65, 1.0, distanceFromBand);
        vec3 mark = mix(vec3(1.0), vec3(0.08), edge);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mark, 0.8 * (1.0 - smoothstep(1.0, 1.35, distanceFromBand)));
    }
}
`;

function addHighlight(material: Material) {
    const { name, constructor } = material.shader;
    const Program = constructor as ShaderClass;
    if (name !== 'ecgl.lambert' || !Program.source) return false;
    const vertex = Program.source(name + '.vertex');
    const fragment = Program.source(name + '.fragment');
    if (!vertex || !fragment?.includes('void main()') || !fragment.includes('v_WorldPosition')) return false;
    const shader = new Program(vertex, fragment.replace('void main()', 'void shadeSurface()') + highlight);
    shader.name = name;
    material.attachShader(shader, true);
    return true;
}

function hoverBand(scale: Scale, series: Surface, indicator: Shapes['indicator']): [number, number] {
    if (indicator.invisible) return [0, 0];
    const axis = series.coordinateSystem.getAxis('z');
    const [min, max] = scale.getExtent();
    const low = axis.dataToCoord(min);
    const perPixel = (axis.dataToCoord(max) - low) / scale.itemSize[1];
    // The continuous visual map links a 12 px band around its circle.
    return [low + indicator.y * perPixel, 6 * Math.abs(perPixel)];
}

function updateBand(material: Material, [center, halfWidth]: [number, number]) {
    const previous = material.get('tfHover');
    if (!Number.isFinite(center) || !Number.isFinite(halfWidth)) return false;
    if (previous?.[0] === center && previous[1] === halfWidth) return false;
    if (!previous && (!halfWidth || !addHighlight(material))) return false;
    material.set('tfHover', [center, halfWidth]);
    return true;
}

export function trackSurfaceHover(chart: EChartsType) {
    const renderer = chart as unknown as Renderer;
    const scaleView = (scale: Scale) => scale && renderer.getViewOfComponentModel?.(scale);
    // GL hides the grid pointer when leaving the mesh for empty space
    // without sending a series mouseout. The scale may already own the hover.
    const leave = () => {
        const view = scaleView(renderer.getModel()?.getComponent('visualMap'));
        if (view && !view._hovering && !view._dragging) view._hideIndicator?.();
    };
    const sync = () => {
        const model = renderer.getModel?.();
        const scale = model?.getComponent('visualMap');
        const shapes = scaleView(scale)?._shapes;
        if (!shapes?.indicator || !shapes.handleLabels || !shapes.indicatorLabel) return;
        showLimits(shapes);
        const series = model.getSeriesByIndex(0);
        const material = series && renderer.getViewOfSeriesModel?.(series)?.groupGL?.childAt(0)?.material;
        if (material && updateBand(material, hoverBand(scale, series, shapes.indicator))) chart.getZr().refresh();
    };
    sync();
    chart.on('rendered', sync);
    chart.on('grid3dhideaxispointer', leave);
    return () => {
        if (chart.isDisposed()) return;
        chart.off('rendered', sync);
        chart.off('grid3dhideaxispointer', leave);
    };
}
