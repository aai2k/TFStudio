import type { ChartSeries } from '../svgChart/lineChart.js';
type Series = { theta: number; psi: number[]; delta: number[] };
type Ellipsometry = { lambda: number[]; series: Series[] };
type Settings = { plot: string; tableStep: number; showPsi: boolean; showDelta: boolean };
type Translation = Record<string, string>;
type Context = { data: { blocks: Record<string, Ellipsometry | { error: string }> }; block: { id: string }; settings: Settings; tr: Translation; designName?: string; designLabel?: string };

/**
 * Ellipsometry block: Ψ(λ) and Δ(λ) per angle as plots, and as a table sampled
 * at a chosen step.
 */

import { lineChartSVG, escapeHtml } from '../svgChart.js';
import {
  num, deg, tt, blockTitle, wrap, table, splitRows, flow, plotHeight, subtitleOf,
} from './format.js';
import { stepIndices } from './spectrum.js';
import { blockData } from './otherSections.js';

const dashFor = (si: number) => si === 0 ? null : (si === 1 ? '4 3' : '1 3');

function angleSuffix(e: Ellipsometry, s: Series) {
  return e.series.length > 1 ? ` ${deg(s.theta)}°` : '';
}

function quantitySeries(e: Ellipsometry, key: 'psi' | 'delta', symbol: string, color: string) {
  return e.series.map((s, si) => ({
    x: e.lambda, y: s[key], color, label: symbol + angleSuffix(e, s), dash: dashFor(si),
  }));
}

function plots(e: Ellipsometry, settings: Settings, tr: Translation) {
  const height = plotHeight(settings.plot);
  if (height <= 0) return '';
  const plotH = Math.max(160, Math.round(height * 0.8));
  const xLabel = tt(tr, 'wavelengthNm', 'Wavelength, nm');
  const one = (series: ReturnType<typeof quantitySeries>, yLabel: string, yMax: number) =>
    `<div class="tf-plot">${lineChartSVG({ width: 720, height: plotH, series: series as ChartSeries[], xLabel, yLabel, yMin: 0, yMax })}</div>`;
  return (settings.showPsi ? one(quantitySeries(e, 'psi', 'Ψ', '#1565c0'), 'Ψ, °', 90) : '')
       + (settings.showDelta ? one(quantitySeries(e, 'delta', 'Δ', '#c62828'), 'Δ, °', 360) : '');
}

function steppedTable(e: Ellipsometry, settings: Settings, tr: Translation) {
  if (!(settings.tableStep > 0)) return '';
  const headers = [escapeHtml(tt(tr, 'lambdaColumn', 'λ, nm'))];
  const cols: number[][] = [];
  for (const s of e.series) {
    const suffix = angleSuffix(e, s);
    if (settings.showPsi) { headers.push(`Ψ${suffix}, °`); cols.push(s.psi); }
    if (settings.showDelta) { headers.push(`Δ${suffix}, °`); cols.push(s.delta); }
  }
  const rows = (stepIndices(e.lambda, settings.tableStep) as number[]).map(i =>
    [String(Math.round(e.lambda[i]! * 10) / 10), ...cols.map(arr => num(arr[i], 2))]);
  const ncol = headers.length <= 4 ? Math.min(3, Math.max(1, Math.ceil(rows.length / 30))) : 1;
  return flow(splitRows(rows, ncol).map(slice => table(headers, slice, { align: headers.map(() => 'r') })));
}

export function buildEllipsometry(ctx: Context) {
  const { tr, settings } = ctx;
  const title = blockTitle(tr, 'ellipsometry', 'Ellipsometry');
  const { d: e, fail } = blockData(ctx, 'ellipsometry', title) as { d: Ellipsometry; fail?: string };
  if (fail) return fail;
  const sub = `${escapeHtml(tt(tr, 'aoi', 'AOI'))} ${e.series.map(s => `${deg(s.theta)}°`).join(', ')}`;
  return wrap('ellipsometry', title, plots(e, settings, tr) + steppedTable(e, settings, tr),
    { subtitle: subtitleOf(ctx, sub), breakable: settings.tableStep > 0 });
}
