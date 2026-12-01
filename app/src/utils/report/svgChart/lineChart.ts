import { resolveXRange, resolveYRange } from './chartRange.js';
import { axisTicksSVG, axisLabelsSVG } from './chartAxes.js';
import { seriesPolylinesSVG, legendLayout, legendSVG, LEGEND_ROW_HEIGHT } from './chartSeries.js';

export type ChartSeries = { x: number[]; y: (number | null)[]; color?: string; label?: string; dash?: string; step?: boolean; breakAtGaps?: boolean };
export type ChartConfig = { width?: number; height?: number; series?: ChartSeries[]; xLabel?: string; yLabel?: string; yMin?: number | null; yMax?: number | null; xMin?: number | null; xMax?: number | null; legend?: boolean; xGuides?: number[] };
export type Geometry = { xMin: number; xMax: number; yMin: number; yMax: number; mL: number; mR: number; mT: number; mB: number; pw: number; ph: number; width: number; height: number; sx: (x: number) => number; sy: (y: number) => number };

const M_LEFT = 56, M_RIGHT = 16, M_TOP = 14, M_BOTTOM = 46;

function emptyChartSVG(width: number, height: number) {
  return `<svg viewBox="0 0 ${width} ${height}" class="tf-chart" xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#fff"/>`
    + `<text x="${width/2}" y="${height/2}" text-anchor="middle" fill="#999" font-size="13">no data</text></svg>`;
}

/**
 * Line chart.
 *
 * The legend sits under the plot, in rows that wrap at the plot width, and
 * adds its own height below `height`, so it never covers a curve and the plot
 * area is the same with or without it.
 *
 * @param {object} cfg
 *   width,height   px of the plot (viewBox; CSS scales to container)
 *   series         [{ x:[…], y:[…], color, label, dash? }]
 *   xLabel,yLabel  axis titles
 *   yMin,yMax      optional fixed y-range (else auto)
 *   xMin,xMax      optional fixed x-range (else from data)
 * @returns {string} `<svg>…</svg>`
 */
export function lineChartSVG(cfg: ChartConfig) {
  const {
    width = 720, height = 320, series = [],
    xLabel = '', yLabel = '',
    yMin: yMinFix, yMax: yMaxFix, xMin: xMinFix, xMax: xMaxFix,
    legend = true, xGuides = [],
  } = cfg;

  const mL = M_LEFT, mR = M_RIGHT, mT = M_TOP, mB = M_BOTTOM;
  const pw = width - mL - mR, ph = height - mT - mB;

  const all = series.filter(s => s.x && s.x.length);
  if (!all.length) return emptyChartSVG(width, height);

  const [xMin, xMax] = resolveXRange(all, xMinFix, xMaxFix);
  const [yMin, yMax] = resolveYRange(all, yMinFix, yMaxFix);

  const sx = (x: number) => mL + (x - xMin) / (xMax - xMin) * pw;
  const sy = (y: number) => mT + (1 - (y - yMin) / (yMax - yMin)) * ph;

  const geom = { xMin, xMax, yMin, yMax, mL, mR, mT, mB, pw, ph, width, height, sx, sy };

  const rows = legend && all.length > 1 ? legendLayout(all, mL, pw) : [];
  const legendHeight = rows.length ? rows.length * LEGEND_ROW_HEIGHT + 4 : 0;
  const total = height + legendHeight;

  const parts = [];
  parts.push(`<svg viewBox="0 0 ${width} ${total}" class="tf-chart" xmlns="http://www.w3.org/2000/svg">`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${total}" fill="#ffffff"/>`);
  parts.push(`<rect x="${mL}" y="${mT}" width="${pw}" height="${ph}" fill="#ffffff" stroke="#888" stroke-width="1"/>`);

  parts.push(...axisTicksSVG(geom));
  // Curves are cut at the plot frame, as the window cuts them, so one past a
  // fixed range does not run through the margins and the legend. The clip's id
  // names its rectangle, so the charts of one report that share a frame share
  // an identical definition.
  const clipId = `tf-plot-${mL}-${mT}-${pw}-${ph}`;
  parts.push(`<clipPath id="${clipId}"><rect x="${mL}" y="${mT}" width="${pw}" height="${ph}"/></clipPath>`);
  parts.push(`<g clip-path="url(#${clipId})">`);
  for (const guide of xGuides) {
    if (guide <= xMin || guide >= xMax || !Number.isFinite(guide)) continue;
    const x = sx(guide).toFixed(1);
    parts.push(`<line x1="${x}" x2="${x}" y1="${mT}" y2="${mT + ph}" stroke="#bbb" stroke-dasharray="3 3"/>`);
  }
  parts.push(...seriesPolylinesSVG(all, sx, sy));
  parts.push('</g>');
  parts.push(...axisLabelsSVG(geom, xLabel, yLabel));
  if (rows.length) parts.push(...legendSVG(rows, height));

  parts.push(`</svg>`);
  return parts.join('');
}
