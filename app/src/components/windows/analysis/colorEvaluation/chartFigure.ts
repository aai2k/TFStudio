import { ANALYSIS_DEFAULTS, environmentColor } from '../../../../constants/analysisDefaults.js';
import { drawChart, useChartTeardown } from '../../../ui/plotSurface.js';
import {
  THIN_X_SYMBOL, cartesianOption, chartColors, chartToolbox, formatChartReadout, itemTooltip, lineSeries,
  scatterSeries, squareGrid, valueAxis,
} from '../../../ui/chartOptions.js';
import { TargetEditorOverlay } from '../../../ui/TargetEditorOverlay.js';
import { useAnalysisColors } from '../../../../state/AnalysisSettingsContext.js';
import {
  LIGHTNESS_DIAGRAMS, POLAR_DIAGRAMS, diagramPlane, locusMarks, locusOutline, planckianLocus, srgbTriangle,
} from '../../../../utils/physics/colorimetry.js';
import { formatTheta } from '../opticalEvaluation/model.js';
import { legendAbove, plotMargin } from '../chrome/plot.js';
import { exposedRgb } from './colorModel.js';
import { rasteriseDiagramFill } from './diagramFill.js';
import type { CustomSeriesOption, EChartsType, LineSeriesOption, ScatterSeriesOption } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { DiagramPlane } from '../../../../utils/physics/colorimetry/diagram.js';
import type { ReportEntry } from './colorModel.js';
import type { ColorState } from './ColorEvaluation.js';
import type { useColorTargetEditor } from './useColorTargetEditor.js';
import type { editableColorTargets } from './colorTargetEdits.js';
declare const React: typeof import('react');
declare const echarts: typeof import('echarts');
type Point = [number, number];
type View = { x: Point; y: Point; interval: number };
type Words = typeof en.colorEval;
type Units = typeof en.units;
type Colors = Record<string, string>;
type Path = { name: string; ink: string; reports: ReportEntry[] };
type Target = { value: Point; label: string };
type Editor = ReturnType<typeof useColorTargetEditor> & { geometry: ReturnType<typeof editableColorTargets>; viewPoints: Point[] | undefined };
type Options = { reports: ReportEntry[]; observer: string; diagram: string; exposure?: string; display: ColorState; c: Palette; tr: Words; units: Units; colors?: Colors; grid?: (aspect: number) => ReturnType<typeof squareGrid>; fill?: boolean; targets?: Target[]; white?: ReportEntry['report']['white']; lightness?: number; viewPoints?: Point[]; drawing?: boolean };

const { createElement: h, useLayoutEffect, useRef } = React;
// Above the plot, the room the other analysis plots leave for the one row of
// legend and toolbox.
const MARGIN = { left: 48, right: 12, top: plotMargin().top, bottom: 42 };
/** The least height the diagram is drawn at, px; below it the plot is too small to read. */
export const CHART_MIN_HEIGHT = 220;

// Wavelengths marked along the spectral locus, nm: every 10 nm where the locus
// spreads out, further apart at its two ends, where it bunches up.
const LOCUS_LABELS = [
  420, 440, 460, 470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 590, 600, 620, 640, 680,
];

// The Planckian locus is drawn from 1000 K, the coolest correlated colour
// temperature the window reports, to 100 000 K, past which it barely moves,
// and marked at the temperatures of common sources. At 160 temperatures, evenly
// spaced in log T, the straight segments between them stay within 3e-5 of the
// curve in x, y, well under a pixel.
const PLANCK_FROM_K = 1000;
const PLANCK_TO_K = 100000;
const PLANCK_STEPS = 160;
const PLANCK_LABELS_K = [1500, 2000, 3000, 4000, 6500, 10000];

// The x, y and u′, v′ diagrams open on the whole spectral locus, with room past
// it on the low sides and the top of u′, v′ for the wavelengths written there,
// clear of the axis numbers; the ticks stay on multiples of the interval. The
// CIELAB and CIELUV planes are framed to the coating instead: a square on the
// white reaching a tenth past the farthest point, so the colour's shift with
// angle fills the plot, as a coating's a*, b* is plotted in a colour
// specification. The whole locus stays on the two chromaticity diagrams; at a
// dark coating's lightness it reaches out to ±200 and more, which left a faint
// reflection's path a dot in the middle. No frame is tighter than ±5, so a
// coating whose colour hardly changes is not stretched until a shift too small
// to see fills the plot: a few units of ΔE*ab are about the least difference
// seen between two colours side by side.
const CHROMATICITY_VIEWS: Record<string, View> = {
  xy: { x: [-0.08, 0.8], y: [-0.08, 0.9], interval: 0.1 },
  uv: { x: [-0.08, 0.7], y: [-0.08, 0.7], interval: 0.1 },
};
const PLANE_LEAST = 5;
const PLANE_MARGIN = 1.1;
// About four grid steps to a side.
const PLANE_STEPS = 4;
// One hue spoke every 30°, so the hue axes at 0°, 90°, 180° and 270° fall on
// spokes with two between each.
const HUE_SPOKE_DEG = 30;

// What is drawn over the fill, which runs from white to full colour, is dark
// with a light halo, and so reads there and on the dark plot past it. The two
// markers take
// their dark from the window's palette; the coating's path and angles, the
// Planckian locus and the sRGB triangle use this ink. The wavelengths are
// written outside the locus, on the plot's background, and follow the theme.
const HALO = { shadowColor: 'rgba(255,255,255,0.9)', shadowBlur: 3 };
const ON_FILL_TEXT = { color: 'rgba(0,0,0,0.85)', textBorderColor: 'rgba(255,255,255,0.9)', textBorderWidth: 2.5 };

/**
 * The lightness the CIELAB and CIELUV planes are drawn at: the highest L* among
 * the angles, rounded up to a whole number. A chromaticity's a*, b* and u*, v*
 * move out from the white as L* rises, so the locus drawn at that lightness
 * takes in every angle's point. Rounding up keeps that, and redraws the fill
 * only when the lightness crosses a whole number, not at every small change
 * while a layer is dragged. L* 0 is black, where every chromaticity falls on
 * one point, so the plane is never drawn below 1.
 */
export function planeLightness(reports: Pick<ReportEntry, "report">[]) {
  return Math.max(1, Math.ceil(Math.max(...reports.map(({ report }) => report.Lab.L))));
}

/** The plane of `diagram` as the window draws it for `reports`: at their white and their lightness. */
export function reportsPlane(reports: { report: ReportEntry['report'] }[], diagram: string) {
  return diagramPlane(diagram, { white: reports[0]!.report.white, lightness: planeLightness(reports) });
}

// The round step, 1, 2 or 5 times a power of ten, at or above `x`.
function roundStep(x: number) {
  const power = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map(m => m * power).find(step => step >= x * (1 - 1e-9))!;
}

/**
 * The extent `id` is drawn over, given the points it has to show: the whole
 * locus on the two chromaticity diagrams, and on the CIELAB and CIELUV planes
 * the coating's points with the white at the centre. A hue and chroma plane is
 * drawn as a disc, so it reaches each point's chroma, its distance from the
 * white; the square a*, b* plane only the larger of its two coordinates.
 */
export function diagramView(id: string, points: Point[]): View {
  if (CHROMATICITY_VIEWS[id]) return CHROMATICITY_VIEWS[id];
  const extent = POLAR_DIAGRAMS.includes(id)
    ? ([p, q]: Point) => Math.hypot(p, q)
    : ([p, q]: Point) => Math.max(Math.abs(p), Math.abs(q));
  const far = Math.max(0, ...points.map(extent).filter(Number.isFinite));
  const reach = Math.max(PLANE_LEAST, far * PLANE_MARGIN);
  const interval = roundStep(reach / PLANE_STEPS);
  const edge = Math.ceil(reach / interval - 1e-9) * interval;
  return { x: [-edge, edge], y: [-edge, edge], interval };
}

/**
 * Everything the fill of `diagram` depends on, as the key it is cached under:
 * the observer's locus, and on the CIELAB and CIELUV planes the lightness, the
 * illuminant's white and the frame as well.
 */
export function fillKey({ diagram, observer, lightness, white, view }: { diagram: string; observer: string; lightness: number; white: ReportEntry['report']['white']; view: View }) {
  const onLightness = LIGHTNESS_DIAGRAMS.includes(diagram)
    ? [lightness, white.X, white.Y, white.Z, view.x[1]] : [];
  return [diagram, observer, ...onLightness].join('|');
}

const within = (value: number, [low, high]: Point) => value >= low && value <= high;
// On a hue and chroma plane, whether a point is inside its disc, which is as
// far as that plane is drawn; anywhere on the others.
const inDisc = (plane: DiagramPlane, view: View, [p, q]: Point) => !plane.polar || Math.hypot(p, q) <= view.x[1];
// Whether a point is on the plot.
const onPlot = (plane: DiagramPlane, view: View, point: Point) =>
  within(point[0], view.x) && within(point[1], view.y) && inDisc(plane, view, point);

// A line through `points`, broken where it leaves the disc of a hue and chroma
// plane. The chart itself clips a line at the edge of the view.
const clippedLine = (plane: DiagramPlane, view: View, points: Point[]) =>
  points.map(point => (inDisc(plane, view, point) ? point : [NaN, NaN]));

// The fill image across the whole view. Its closure holds the canvas, which the
// option comparison cannot see, so the image's number stands in for it.
function fillSeries(image: HTMLCanvasElement & { imageId: number }, view: View): CustomSeriesOption & { imageId: number } {
  return {
    name: '', type: 'custom', coordinateSystem: 'cartesian2d', data: [0],
    animation: false, silent: true, z: 0, imageId: image.imageId,
    renderItem: (params, api) => {
      const [left, top] = api.coord([view.x[0], view.y[1]]);
      const [right, bottom] = api.coord([view.x[1], view.y[0]]);
      return {
        type: 'image',
        style: { image, x: left, y: top, width: right! - left!, height: bottom! - top! },
        clipPath: { type: 'rect', shape: params.coordSys },
      };
    },
  };
}

// Rings of equal chroma and spokes of equal hue, over the fill.
function polarGridSeries(view: View, color: string) {
  const reach = view.x[1];
  const line = (data: Point[]) => lineSeries({ data, name: '', color, width: 0.8, silent: true, z: 1 });
  const rings = [];
  for (let r = view.interval; r <= reach + 1e-9; r += view.interval) {
    rings.push(line(Array.from({ length: 121 }, (_, i) => {
      const angle = (i / 120) * 2 * Math.PI;
      return [r * Math.cos(angle), r * Math.sin(angle)];
    })));
  }
  const spokes = Array.from({ length: 360 / HUE_SPOKE_DEG }, (_, i) => {
    const angle = (i * HUE_SPOKE_DEG * Math.PI) / 180;
    return line([[0, 0], [reach * Math.cos(angle), reach * Math.sin(angle)]]);
  });
  return [...rings, ...spokes];
}

// The direction square to the locus at `lam`, away from the white point, on the
// plot: x to the right, y down. The grid keeps one data unit as long on both
// axes, so a direction in the data is the same direction on the plot.
function outwardNormal(plane: DiagramPlane, observer: string, lam: number, [p, q]: Point): Point {
  const [before, after] = locusMarks(plane, observer, [lam - 5, lam + 5]).map(mark => mark.at);
  const tangent: Point = [after![0]! - before![0]!, -(after![1]! - before![1]!)];
  const away: Point = [p - plane.white[0]!, -(q - plane.white[1]!)];
  const normal: Point = [tangent[1], -tangent[0]];
  const sign = normal[0] * away[0] + normal[1] * away[1] < 0 ? -1 : 1;
  const length = Math.hypot(...normal) || 1;
  return [sign * normal[0] / length, sign * normal[1] / length];
}

// How far a wavelength is written from its point on the locus, px.
const LABEL_GAP = 6;

// Which way a wavelength's text runs from its point, so the whole text is on
// the outer side of the locus and none of it lies on the fill. Directions
// within 22.5° of an axis centre the text on that axis.
function labelBeside([nx, ny]: Point) {
  const side = <T extends string>(v: number, low: T, mid: T, high: T): T => (v > 0.38 ? high : v < -0.38 ? low : mid);
  return {
    align: side(nx, 'right', 'center', 'left'),
    verticalAlign: side(ny, 'bottom', 'middle', 'top'),
  };
}

// The wavelengths along the locus. They sit on the plot's background, in the
// theme's text colour, edged in that background so grid lines and the edge of
// the fill do not cut through them. Each is set off its point square to the
// locus; the gap is given to the series' labelLayout, which replaces each
// label's own offset with its dx and dy.
function wavelengthSeries(plane: DiagramPlane, observer: string, view: View, c: Palette) {
  const marks = locusMarks(plane, observer, LOCUS_LABELS).filter(mark => onPlot(plane, view, mark.at as Point));
  const normals = marks.map(({ lam, at }) => outwardNormal(plane, observer, lam, at as Point));
  const series = scatterSeries({
    name: '', color: c.text, symbolSize: 3, silent: true,
    data: marks.map(({ lam, at }, index) => ({ value: at, wavelength: lam, label: labelBeside(normals[index]!) })),
  });
  series.label = {
    show: true, position: 'inside', color: c.text, fontSize: 10,
    textBorderColor: chartColors(c).background, textBorderWidth: 3,
    formatter: params => String((params.data as { wavelength: number }).wavelength),
  };
  series.labelLayout = ({ dataIndex }) => ({
    hideOverlap: true, dx: normals[dataIndex!]![0] * LABEL_GAP, dy: normals[dataIndex!]![1] * LABEL_GAP,
  });
  return series;
}

// The first argument is what the locus is drawn on, the second what names it.
function planckianSeries({ plane, observer, view }: { plane: DiagramPlane; observer: string; view: View }, { tr, units }: { tr: Words; units: Units }) {
  const temperatures = Array.from({ length: PLANCK_STEPS }, (_, i) =>
    PLANCK_FROM_K * Math.pow(PLANCK_TO_K / PLANCK_FROM_K, i / (PLANCK_STEPS - 1)));
  const curve = lineSeries({
    data: clippedLine(plane, view, planckianLocus(plane, observer, temperatures).map(point => point.at as Point)),
    name: tr.chartPlanckian, color: ON_FILL_TEXT.color, width: 1.2, silent: true,
  });
  Object.assign(curve.lineStyle!, HALO);
  const marks = scatterSeries({
    name: tr.chartPlanckian, color: ON_FILL_TEXT.color, symbolSize: 4, silent: true,
    data: planckianLocus(plane, observer, PLANCK_LABELS_K)
      .filter(point => onPlot(plane, view, point.at as Point))
      .map(point => ({ value: point.at, T: point.T })),
  });
  marks.label = {
    show: true, position: 'bottom', fontSize: 9, ...ON_FILL_TEXT,
    formatter: params => `${(params.data as { T: number }).T} ${units.K}`,
  };
  marks.labelLayout = { hideOverlap: true };
  return [curve, marks];
}

function whiteSeries(plane: DiagramPlane, tr: Words, colors: Colors) {
  const white = scatterSeries({
    data: [plane.white], name: tr.chartWhitePoint,
    color: colors.whitePoint, symbol: THIN_X_SYMBOL, symbolSize: 13,
  });
  Object.assign(white.itemStyle!, { borderColor: 'rgba(255,255,255,0.9)', borderWidth: 1, ...HALO });
  white.z = 6;
  return white;
}

// One point per angle, filled with the colour at that angle at the window's
// exposure, joined in the order the angles are listed so a shift with angle
// reads as a path. Each point carries its angle where the labels do not
// overlap. ECharts keeps overlapping labels in series order, so the two ends
// are a series ahead of the points between them: their labels are the ones
// kept, and they are drawn on top, so the path's direction reads even when a
// range of angles puts the points close together.
function coatingSeries({ path, plane, exposure }: { path: Path; plane: DiagramPlane; exposure: string }) {
  const { name, ink, reports } = path;
  const data = reports.map(({ theta, report }) => ({
    value: plane.ofReport(report), theta, itemStyle: { color: exposedRgb(report, exposure) },
  }));
  const points = (items: typeof data, z: number) => {
    const series = scatterSeries({
      data: items, name, color: ink, symbol: 'circle', symbolSize: 14,
    });
    Object.assign(series.itemStyle!, { borderColor: ink, borderWidth: 2, ...HALO });
    series.z = z;
    series.tooltip = {
      formatter: params => [
        `${name}, ${formatTheta((params.data as { theta: number }).theta)}°`,
        `${plane.axes[0]} ${formatChartReadout((params.value as Point)[0])}   ${plane.axes[1]} ${formatChartReadout((params.value as Point)[1])}`,
      ].join('<br>'),
    };
    return series;
  };
  if (data.length < 2) return [points(data, 7)];
  const labelled = (series: ScatterSeriesOption) => Object.assign(series, {
    label: {
      show: true, position: 'right', distance: 7, fontSize: 10, fontWeight: 600, ...ON_FILL_TEXT,
      formatter: (params: { data: { theta: number } }) => `${formatTheta(params.data.theta)}°`,
    },
    labelLayout: { hideOverlap: true },
  });
  const line = lineSeries({
    data: data.map(point => point.value), name,
    color: ink, width: 1.5, silent: true, z: 6,
  });
  Object.assign(line.lineStyle!, HALO);
  const ends = labelled(points([data[0]!, data.at(-1)!], 8));
  const between = data.slice(1, -1);
  return between.length ? [line, ends, labelled(points(between, 7))] : [line, ends];
}

// Merit-function colour targets, each a hollow diamond in the dark ink at its
// own coordinates on the plane, labelled where it has a label: the angle its
// rows are scored at. The diamonds are drawn as a target is drawn on Optical
// Evaluation's plot, beside the coating's own points; while targets are
// edited, the editor over the chart picks them up.
function targetSeries(targets: Target[], plane: DiagramPlane, tr: Words, ink: string) {
  const series = scatterSeries({
    data: targets.map(target => ({ value: target.value, label: target.label })) as unknown as ScatterSeriesOption['data'], color: 'transparent',
    symbol: 'diamond', symbolSize: 15,
  });
  Object.assign(series.itemStyle!, { borderColor: ink, borderWidth: 2, ...HALO });
  series.z = 7;
  series.label = {
    show: true, position: 'left', distance: 6, fontSize: 10, fontWeight: 600, ...ON_FILL_TEXT,
    formatter: params => (params.data as { label: string }).label ?? '',
  };
  series.labelLayout = { hideOverlap: true };
  series.tooltip = {
    formatter: params => [
      [tr.chartTarget, (params.data as { label: string }).label].filter(Boolean).join(', '),
      `${plane.axes[0]} ${formatChartReadout((params.value as Point)[0])}   ${plane.axes[1]} ${formatChartReadout((params.value as Point)[1])}`,
    ].join('<br>'),
  };
  return series;
}

// The paths drawn: the coating's, outlined in the window's dark ink, or under
// All one per environment, named after it and outlined in its colour.
function coatingPaths(reports: ReportEntry[], tr: Words, colors: Colors) {
  if (!reports[0]!.env) return [{ name: tr.chartCoating, ink: colors.coating!, reports }];
  const paths = new Map<number, Path>();
  for (const entry of reports) {
    const { number, label } = entry.env!;
    if (!paths.has(number)) paths.set(number, { name: label, ink: environmentColor(colors, number), reports: [] });
    paths.get(number)!.reports.push(entry);
  }
  return [...paths.values()];
}

// The legend sits on the plot's background, not on the fill, so the series drawn
// in dark ink for the fill are keyed there in the theme's text colour.
function legendEntries(series: { name?: string | number }[], tr: Words, text: string) {
  const dark = new Set([tr.chartCoating, tr.chartWhitePoint, tr.chartPlanckian, tr.chartSrgb]);
  const names = [...new Set(series.map(item => item.name).filter(Boolean) as string[])];
  return names.map(name => (dark.has(name)
    ? { name, itemStyle: { color: text, borderColor: text }, lineStyle: { color: text } }
    : name));
}

// An axis over `range`, its line on the frame's edge and its ticks on multiples
// of `interval`. A fixed interval is ticked from the axis minimum; a bounded one
// on its multiples, so a frame from -0.08 is ticked at 0, 0.1, 0.2, and the
// edge itself, which is no tick, is not numbered.
function frameAxis(style: Parameters<typeof valueAxis>[0], [min, max]: Point, interval: number) {
  const onTick = Math.abs(min / interval - Math.round(min / interval)) < 1e-9;
  const axis = valueAxis({ ...style, min, max, axisLabel: { showMinLabel: onTick } });
  return {
    ...axis,
    minInterval: interval,
    maxInterval: interval,
    axisLine: { ...axis.axisLine, onZero: false },
  };
}

/**
 * The diagram `diagram` with the colour at each angle on it.
 *
 * @param {object} args
 * @param {{theta:number, report:object}[]} args.reports  the colour at each
 *        angle, at least one, as computeColorReports gives them
 * @param {string} args.observer  '2' or '10'
 * @param {string} args.diagram  one of DIAGRAM_IDS; the CIELAB and CIELUV
 *        planes are drawn at the lightness planeLightness gives
 * @param {string} [args.exposure='1']  the window's exposure, which the points
 *        are filled at
 * @param {object} args.display  showWavelengths, showWhite, showPlanckian,
 *        showSrgb
 * @param {object} args.tr  t.colorEval, which names the series
 * @param {object} args.units  t.units
 * @param {object} [args.colors]  the window's palette
 * @param {(aspect:number) => object} [args.grid]  the plot rectangle for a
 *        given width over height
 * @param {boolean} [args.fill=true]  whether to rasterise the fill
 * @param {{value:number[], label:?string}[]} [args.targets]  merit-function
 *        targets, each at its coordinates on the diagram's plane
 * @param {{X:number, Y:number, Z:number}} [args.white]  the illuminant's
 *        white, read from the first report when there is one
 * @param {number} [args.lightness]  the L* the CIELAB and CIELUV planes are
 *        drawn at, in place of the one planeLightness takes from the reports
 * @param {number[][]} [args.viewPoints]  points on the plane the frame is
 *        sized to hold besides the reports, in place of the targets: a target
 *        being dragged keeps the frame it was grabbed in
 * @param {boolean} [args.drawing=false]  whether a target is being drawn: the
 *        pointer then belongs to the target editor, so the readout, which
 *        would freeze under it, and the rectangle zoom, which would take the
 *        press meant for a target, are off
 */
export function buildChromaticityOption({
  reports, observer, diagram, exposure = '1', display, c, tr, units,
  colors = ANALYSIS_DEFAULTS.colorEvaluation.colors, grid, fill = true, targets = [], white = reports[0]!.report.white,
  lightness = planeLightness(reports), viewPoints = targets.map(target => target.value), drawing = false,
}: Options) {
  const text = c.text || '#cccccc';
  const gridColor = c.border || '#3a3a3a';
  const plane = diagramPlane(diagram, { white, lightness });
  const outline = locusOutline(plane, observer) as Point[];
  const shown = [...reports.map(({ report }) => plane.ofReport(report) as Point), ...viewPoints];
  const view = diagramView(diagram, shown);
  const image = fill && rasteriseDiagramFill(
    fillKey({ diagram, observer, lightness, white, view }),
    { plane, outline, view, discRadius: plane.polar ? view.x[1] : null },
  );

  const series: (CustomSeriesOption | LineSeriesOption | ScatterSeriesOption)[] = [];
  if (image) series.push(fillSeries(image, view));
  if (plane.polar) series.push(...polarGridSeries(view, c.textDim || gridColor));
  series.push(lineSeries({
    data: clippedLine(plane, view, [...outline, outline[0]!]), name: tr.chartLocus, color: text, width: 1.3, silent: true,
  }));
  if (display.showWavelengths) series.push(wavelengthSeries(plane, observer, view, c));
  if (display.showPlanckian) series.push(...planckianSeries({ plane, observer, view }, { tr, units }));
  if (display.showSrgb) {
    const triangle = lineSeries({
      data: clippedLine(plane, view, srgbTriangle(plane) as Point[]), name: tr.chartSrgb, color: ON_FILL_TEXT.color,
      width: 1, dash: 'dashed', silent: true,
    });
    Object.assign(triangle.lineStyle!, HALO);
    series.push(triangle);
  }
  if (display.showWhite) series.push(whiteSeries(plane, tr, colors));
  if (targets.length) series.push(targetSeries(targets, plane, tr, colors.coating!));
  if (reports.length) {
    for (const path of coatingPaths(reports, tr, colors)) series.push(...coatingSeries({ path, plane, exposure }));
  }

  const aspect = (view.x[1] - view.x[0]) / (view.y[1] - view.y[0]);
  return cartesianOption({
    colors: c,
    grid: grid ? grid(aspect) : MARGIN,
    fileName: 'chromaticity',
    tooltip: drawing ? { show: false } : itemTooltip(),
    toolbox: drawing ? chartToolbox('chromaticity', { dataZoom: false }) : undefined,
    legend: { ...legendAbove({ color: text }), data: legendEntries(series, tr, text) },
    xAxis: frameAxis({ name: plane.axes[0], color: text, gridColor, nameGap: 24 }, view.x, view.interval),
    yAxis: frameAxis({ name: plane.axes[1], color: text, gridColor, nameGap: 28 }, view.y, view.interval),
    series,
  });
}

/**
 * The diagram, with the target editor over it while targets are edited.
 * `editor` is useColorTargetEditor's, with `geometry` the diamonds as the
 * overlay takes them and `viewPoints` the points the frame holds while editing
 * (heldFrame.js); a drawing on the diagram is a point, made by a click.
 */
export function ChromaticityChart(props: Options & { editor: Editor }) {
  const divRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const colors = useAnalysisColors('colorEvaluation');
  const { c, editor } = props;
  const redraw = () => {
    drawChart(divRef.current, chartRef, buildChromaticityOption({
      ...props, colors, drawing: editor.editMode && editor.editTool === 'draw', viewPoints: editor.viewPoints,
      grid: aspect => squareGrid(divRef.current, MARGIN, aspect),
    }));
  };
  useLayoutEffect(redraw);
  useChartTeardown(divRef, chartRef, redraw);
  if (typeof echarts === 'undefined') return h('div', {
    style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: c.textDim },
  }, 'ECharts not loaded');
  const fill = { width: '100%', height: '100%', minHeight: CHART_MIN_HEIGHT };
  return h('div', { style: { position: 'relative', ...fill } },
    h('div', { ref: divRef, style: fill }),
    h(TargetEditorOverlay, {
      chartRef, geometry: editor.geometry, enabled: editor.editMode, tool: editor.editTool,
      drawShape: 'point', createOnClick: true, drawColor: colors.coating, handleFill: c.panel,
      onCreate: editor.onCreate, onEdit: editor.onEdit as Parameters<typeof TargetEditorOverlay>[0]['onEdit'], onDelete: editor.onDelete as Parameters<typeof TargetEditorOverlay>[0]['onDelete'],
    }),
  );
}
