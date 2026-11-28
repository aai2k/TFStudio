import { ANALYSIS_DEFAULTS, environmentColor } from '../../../../constants/analysisDefaults.js';
import {
    cartesianOption, chartToolbox, formatChartNumber, itemTooltip, lineSeries, niceTickInterval,
    scatterSeries, valueAxis,
} from '../../../ui/chartOptions.js';
import { environmentLegend } from '../chrome/environmentLegend.js';
import { plotMargin } from '../chrome/plot.js';
import { clipPolyline } from './clipPolyline.js';
import type { Box } from './clipPolyline.js';
type Point = [number, number];
type Arc = { layerNum: number; material: string; re: number[]; im: number[] };
export type PlotLocus = { pol: string; view: string; arcs: Arc[]; marks: { eta0: Point; etaS: Point; Y0: Point }; env?: { number: number; label: string } };
type Marks = Record<string, string> & { start: string; end: string; target: string };
type Colors = { text: string; border: string; [key: string]: string };
type Locus = { id: string; color: string; dash: 'dash' | 'solid'; suffix: string; materials: Set<string>; data: (Point | null)[]; lastArc?: number };
type Look = { polLabel: string; envColor: string | null; envLabel: string; dash: 'dash' | 'solid' };
type Navigation = { range: Box | null; start: number; end: number };

const FACTORY = ANALYSIS_DEFAULTS.admittanceDiagram.colors;
const MAX_LEGEND_CHARS = 16;
const REFLECTION_RANGE: Box & { interval: number } = { x: [-1.2, 1.2], y: [-1.2, 1.2], interval: 0.4 };
const FRAME_SPAN = 4;
const ZOOM_OUT_FACTOR = 4;
export const ADMITTANCE_ZOOM_IDS = Object.freeze({
    x: 'admittance-x-zoom',
    y: 'admittance-y-zoom',
});

function navigationDomain(range: Box | null): Navigation {
    if (!range) return { range: null, start: 0, end: 100 };
    const centerX = (range.x[0] + range.x[1]) / 2;
    const centerY = (range.y[0] + range.y[1]) / 2;
    const half = (range.x[1] - range.x[0]) * ZOOM_OUT_FACTOR / 2;
    const initialSpan = 100 / ZOOM_OUT_FACTOR;
    return {
        range: {
            x: [centerX - half, centerX + half],
            y: [centerY - half, centerY + half],
        },
        start: (100 - initialSpan) / 2,
        end: (100 + initialSpan) / 2,
    };
}

function resetViewPatch(navigation: Navigation) {
    return {
        xAxis: [{ min: navigation.range?.x[0], max: navigation.range?.x[1] }],
        yAxis: [{ min: navigation.range?.y[0], max: navigation.range?.y[1] }],
        dataZoom: [
            { id: ADMITTANCE_ZOOM_IDS.x, start: navigation.start, end: navigation.end },
            { id: ADMITTANCE_ZOOM_IDS.y, start: navigation.start, end: navigation.end },
        ],
    };
}

function niceSquareRange(x: Point, y: Point): Box & { interval: number } {
    const span = Math.max(x[1] - x[0], y[1] - y[0]);
    const interval = niceTickInterval(span, { targetTicks: 6 });
    const centerX = Math.round(((x[0] + x[1]) / 2) / interval) * interval;
    const centerY = Math.round(((y[0] + y[1]) / 2) / interval) * interval;
    const halfTicks = Math.max(
        1,
        Math.ceil(Math.max(centerX - x[0], x[1] - centerX) / interval),
        Math.ceil(Math.max(centerY - y[0], y[1] - centerY) / interval),
    );
    const half = halfTicks * interval;
    return {
        x: [centerX - half, centerX + half],
        y: [centerY - half, centerY + half],
        interval,
    };
}

function shortName(material: string, matName: Record<string, string>) {
    const name = matName?.[material];
    if (!name) return '';
    return name.length > MAX_LEGEND_CHARS ? `${name.slice(0, MAX_LEGEND_CHARS - 1)}…` : name;
}

function legendName(layerNum: number, material: string, matName: Record<string, string>, polLabel: string) {
    const short = shortName(material, matName);
    return short ? `L${layerNum} ${short}${polLabel}` : `L${layerNum}${polLabel}`;
}

/**
 * The square the arcs are cut to around a view `{ x, y }`: centred on it and
 * as many views wide as the zoomable area the window opens on, so at opening
 * it is that area. A mirror's outer arcs reach admittances of 1e16 and beyond,
 * and the parts far outside the view are what the chart would otherwise lay
 * out and paint on every frame without showing them. The chart cuts them anew
 * as the view moves (AdmittanceChart).
 */
export function cutAround(view: Box | null | undefined): Box | null {
    if (!view) return null;
    const half = Math.max(view.x[1] - view.x[0], view.y[1] - view.y[0]) * ZOOM_OUT_FACTOR / 2;
    const cx = (view.x[0] + view.x[1]) / 2, cy = (view.y[0] + view.y[1]) / 2;
    return { x: [cx - half, cx + half], y: [cy - half, cy + half] };
}

/**
 * Arcs drawn in one colour and dash, gathered into one line series with a gap
 * between consecutive arcs, each cut to `box` when one is given.
 *
 * ECharts lays out and paints every series on each pan and zoom frame, at a
 * cost per series that far outweighs its cost per point, so a stack of a few
 * hundred layers drawn one series per arc would spend most of each frame there.
 */
function addToLocus(loci: Map<string, Locus>, arc: Arc, { color, dash, materialName, suffix }: { color: string; dash: 'dash' | 'solid'; materialName: string; suffix: string }, box: Box | null, order: number) {
    const id = `locus|${color}|${dash}|${suffix}`;
    let locus = loci.get(id);
    if (!locus) {
        locus = { id, color, dash, suffix, materials: new Set(), data: [] };
        loci.set(id, locus);
    }
    locus.lastArc = order;
    if (materialName) locus.materials.add(materialName);
    const runs = box ? clipPolyline(arc.re, arc.im, box) : [arc.re.map((re, index): Point => [re, arc.im[index]!])];
    for (const run of runs) {
        if (locus.data.length) locus.data.push(null);
        for (const point of run) locus.data.push(point);
    }
}

// `cutTo` is not an ECharts setting: it records on the series the square its
// data was cut to, so the chart can tell when the view outgrows it.
function locusSeries({ id, color, dash, suffix, materials, data }: Locus, box: Box | null) {
    const name = `${[...materials].join(', ')}${suffix}`.trim();
    return {
        ...lineSeries({ data, name, color, width: 2, dash, lineCap: 'round', lineJoin: 'round' }),
        id, ...(box ? { cutTo: box } : {}),
    };
}

// How the loci of one item are drawn: in its polarization's dash and, under
// All, in its environment's colour, each named in the labels.
function locusLook(item: PlotLocus, severalPolarizations: boolean, marks: Marks): Look {
    return {
        polLabel: severalPolarizations ? ` (${item.pol})` : '',
        envColor: item.env ? environmentColor(marks, item.env.number) : null,
        envLabel: item.env ? ` (${item.env.label})` : '',
        dash: item.pol === 'p' ? 'dash' : 'solid',
    };
}

const hasSeveralPolarizations = (source: PlotLocus[]) => new Set(source.map(item => item.pol)).size > 1;

function arcColor(look: Look, arc: Arc, matColorMap: Record<string, string | undefined>) {
    return look.envColor || matColorMap[arc.material] || '#aaaaaa';
}

// The loci in drawing order: the one holding the last arc drawn goes on top,
// so where arcs overlap, the outermost layer shows, as it would arc by arc.
function collectLoci(source: PlotLocus[], matColorMap: Record<string, string | undefined>, matName: Record<string, string>, marks: Marks, box: Box | null) {
    const several = hasSeveralPolarizations(source);
    const loci = new Map<string, Locus>();
    let order = 0;
    for (const item of source) {
        const look = locusLook(item, several, marks);
        for (const arc of item.arcs) {
            addToLocus(loci, arc, {
                color: arcColor(look, arc, matColorMap), dash: look.dash,
                materialName: shortName(arc.material, matName), suffix: look.polLabel + look.envLabel,
            }, box, order++);
        }
    }
    return [...loci.values()].sort((a, b) => a.lastArc! - b.lastArc!);
}

function arcEnds(source: PlotLocus[], matColorMap: Record<string, string | undefined>, matName: Record<string, string>, marks: Marks) {
    const several = hasSeveralPolarizations(source);
    return source.flatMap(item => {
        const look = locusLook(item, several, marks);
        return item.arcs.map(arc => ({
            name: legendName(arc.layerNum, arc.material, matName, look.polLabel) + look.envLabel,
            value: [arc.re.at(-1), arc.im.at(-1)],
            itemStyle: { color: arcColor(look, arc, matColorMap) },
        }));
    });
}

/** Every arc's end, one point each, carrying its layer's name for the tooltip. */
function arcEndSeries(ends: ReturnType<typeof arcEnds>, textColor: string) {
    const series = scatterSeries({ data: ends, name: '', symbol: 'circle', symbolSize: 6 });
    series.itemStyle!.borderColor = textColor;
    series.itemStyle!.borderWidth = 1;
    return series;
}

const isReflection = (series: PlotLocus[] | null | undefined) => series?.[0]?.view === 'reflection';

function arcExtent(arc: Arc) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let index = 0; index < arc.re.length; index++) {
        x0 = Math.min(x0, arc.re[index]!); x1 = Math.max(x1, arc.re[index]!);
        y0 = Math.min(y0, arc.im[index]!); y1 = Math.max(y1, arc.im[index]!);
    }
    return Math.hypot(x1 - x0, y1 - y0);
}

export function computeAdmittanceRange(series: PlotLocus[] | null | undefined) {
    if (!series?.length) return null;
    if (isReflection(series)) return REFLECTION_RANGE;
    const sized = series.flatMap(item => item.arcs).map(arc => ({ arc, extent: arcExtent(arc) }));
    if (!sized.length) return null;
    const reference = Math.max(...series.flatMap(item => [
        Math.hypot(...item.marks.eta0), Math.hypot(...item.marks.etaS),
    ]));
    const limit = Math.max(FRAME_SPAN * reference, Math.min(...sized.map(item => item.extent)));
    const low: Point = [Infinity, Infinity], high: Point = [-Infinity, -Infinity];
    const include = ([x, y]: Point) => {
        low[0] = Math.min(low[0], x); high[0] = Math.max(high[0], x);
        low[1] = Math.min(low[1], y); high[1] = Math.max(high[1], y);
    };
    for (const { arc, extent } of sized) {
        if (extent > limit) continue;
        for (let index = 0; index < arc.re.length; index++) include([arc.re[index]!, arc.im[index]!]);
    }
    for (const item of series) { include(item.marks.eta0); include(item.marks.etaS); }
    if (!Number.isFinite(low[0])) return null;
    const cx = (low[0] + high[0]) / 2, cy = (low[1] + high[1]) / 2;
    const half = Math.max((high[0] - low[0]) / 2, (high[1] - low[1]) / 2, 1e-9) * 1.12;
    return niceSquareRange([cx - half, cx + half], [cy - half, cy + half]);
}

function labeledMarker(point: Point, { name, color, symbol, label, position, textColor, size = 10 }: { name: string; color: string; symbol: string; label: string; position: 'top' | 'right' | 'bottom'; textColor: string; size?: number }) {
    const series = scatterSeries({ data: [point], name, color, symbol, symbolSize: size });
    series.label = { show: !!label, formatter: label, position, color, fontSize: 11 };
    series.itemStyle!.borderColor = textColor;
    series.itemStyle!.borderWidth = 1;
    return series;
}

// The environments a source draws under All, in order, each once.
function sourceEnvironments(source: PlotLocus[] | null | undefined) {
    const byNumber = new Map<number, { number: number; label: string }>();
    for (const item of source || []) if (item.env) byNumber.set(item.env.number, item.env);
    return [...byNumber.values()];
}

// η_s, Y₀ and η₀ of each locus, named on the first alone.
function boundaryMarks(source: PlotLocus[], colors: Colors, marks: Marks) {
    const several = hasSeveralPolarizations(source);
    return source.flatMap((item, index) => {
        const { envColor } = locusLook(item, several, marks);
        const label = (text: string) => (index > 0 ? '' : text);
        return [
            labeledMarker(item.marks.etaS, {
                name: '', color: envColor || marks.start, symbol: 'rect', label: label('η_s'),
                position: 'top', textColor: colors.text,
            }),
            labeledMarker(item.marks.Y0, {
                name: '', color: envColor || marks.end, symbol: 'diamond', label: label('Y₀'),
                position: 'right', textColor: colors.text,
            }),
            labeledMarker(item.marks.eta0, {
                name: '', color: envColor || marks.target, symbol: 'cross', label: label('η₀'),
                position: 'bottom', textColor: envColor || marks.target, size: 12,
            }),
        ];
    });
}

/**
 * The loci of `source`, one polarization each, and under All one per
 * environment and polarization, each naming its environment in `env`. A locus
 * is coloured by each layer's material, or under All in its environment's
 * colour in `marks`, with η_s, Y₀ and η₀ marked in that colour too; the marks
 * are named on the first locus alone. The arcs of one colour and dash share a
 * series, cut to `box`, and every arc's end is a point of one series, named
 * after its layer.
 */
function admittanceSeries(source: PlotLocus[] | null | undefined, { matColorMap, matName, colors, marks }: { matColorMap: Record<string, string | undefined>; matName: Record<string, string>; colors: Colors; marks: Marks }, box: Box | null) {
    if (!source?.length) return [];
    const drawn: (ReturnType<typeof lineSeries> | ReturnType<typeof scatterSeries>)[] = [
        ...collectLoci(source, matColorMap, matName, marks, box).map(locus => locusSeries(locus, box)),
        arcEndSeries(arcEnds(source, matColorMap, matName, marks), colors.text),
        ...boundaryMarks(source, colors, marks),
    ];
    if (isReflection(source)) {
        const circle = Array.from({ length: 181 }, (_, index) => {
            const angle = index * Math.PI * 2 / 180;
            return [Math.cos(angle), Math.sin(angle)];
        });
        drawn.unshift(lineSeries({ data: circle, name: '', color: colors.border, width: 1, dash: 'dot', silent: true, z: 0 }));
    }
    return drawn;
}

/**
 * The arcs' line series cut around `view`, `{ x, y }`, as series to merge by
 * id, each recording the square it was cut to.
 */
export function admittanceLociAround(source: PlotLocus[] | null | undefined, matColorMap: Record<string, string | undefined>, matName: Record<string, string>, view: Box, { marks = FACTORY }: { marks?: Marks } = {}) {
    if (!source?.length) return [];
    const box = cutAround(view);
    return collectLoci(source, matColorMap, matName, marks, box).map(({ id, data }) => ({ id, data, cutTo: box }));
}

/**
 * The diagram's chart. `marks` holds the window's colours, the factory ones
 * unless given, and `grid` the plot's box, plotMargin unless given.
 */
export function buildAdmittanceOption(source: PlotLocus[] | null | undefined, matColorMap: Record<string, string | undefined>, matName: Record<string, string>, colors: Colors, { marks = FACTORY, grid }: { marks?: Marks; grid?: NonNullable<Parameters<typeof cartesianOption>[0]>['grid'] } = {}) {
    const range = computeAdmittanceRange(source);
    const navigation = navigationDomain(range);
    const symbol = isReflection(source) ? 'Γ' : 'Y';
    const series = admittanceSeries(source, { matColorMap, matName, colors, marks }, cutAround(range));
    const environments = sourceEnvironments(source);
    const key = environments.length ? environmentLegend(environments, marks, colors.text) : null;
    if (key) series.push(...key.series);
    return cartesianOption({
        colors,
        grid: grid || plotMargin(),
        legend: key?.legend,
        fileName: 'admittance',
        toolbox: chartToolbox('admittance', {
            colors, resetView: resetViewPatch(navigation),
        }),
        tooltip: itemTooltip(),
        xAxis: valueAxis({
            name: `Re(${symbol})`, color: colors.text, gridColor: colors.border,
            min: navigation.range?.x[0], max: navigation.range?.x[1], splitNumber: 6,
            scale: !range, formatter: formatChartNumber,
        }),
        yAxis: valueAxis({
            name: `Im(${symbol})`, color: colors.text, gridColor: colors.border,
            min: navigation.range?.y[0], max: navigation.range?.y[1], splitNumber: 6,
            scale: !range, formatter: formatChartNumber,
        }),
        // X and Y need independent percentage windows. A single dataZoom model
        // linked to both axes makes ECharts reuse one brush percentage for the
        // two dimensions, so a non-square rectangle gives Re(Y) the Im(Y)
        // scale. AdmittanceChart owns wheel/pan input so it can dispatch both
        // axis ranges in one animation-free frame and lock their spans. Native
        // inside-zoom panning adds a 100 ms transition to every drag update.
        dataZoom: [
            {
                id: ADMITTANCE_ZOOM_IDS.x,
                type: 'inside', xAxisIndex: 0, filterMode: 'none',
                zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false,
                start: navigation.start, end: navigation.end,
            },
            {
                id: ADMITTANCE_ZOOM_IDS.y,
                type: 'inside', yAxisIndex: 0, filterMode: 'none',
                zoomOnMouseWheel: false, moveOnMouseMove: false, moveOnMouseWheel: false,
                start: navigation.start, end: navigation.end,
            },
        ],
        series,
    });
}
