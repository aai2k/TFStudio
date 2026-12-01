import { lineChartSVG, escapeHtml } from '../svgChart.js';
import { DASH, tt as lookup, table, plotHeight } from './format.js';
import { stepIndices } from './spectrum.js';
import {
  monteCarloCorridor, monteCarloDelayRange, monteCarloPlotX, monteCarloViewAxis,
} from '../../../components/windows/analysis/errorAnalysis/viewModel.js';
import en from '../../../constants/locales/en.js';
import type { CompletedMonteCarloView, MonteCarloViewSpread } from '../../../components/windows/analysis/errorAnalysis/monteCarloTypes.js';
import type { MonteCarloReportRun } from '../reportData/monteCarlo.js';

export type MonteCarloReportTranslation = Partial<typeof en.report> & { analysisLocale?: typeof en };
type Translation = MonteCarloReportTranslation;
type Settings = { plot?: string; envelope?: boolean; tableStep: number };
type Axis = ReturnType<typeof monteCarloViewAxis>;
type Band = ReturnType<typeof monteCarloCorridor>;
type Plot = {
  axis: Axis;
  spread: Omit<MonteCarloViewSpread, 'validCounts'> & { validCounts?: number[] };
  band: Band;
  x: number[];
  k: number;
  color: string;
  field: boolean;
  guides?: number[];
};
const tt = (tr: Translation, key: string, fallback: string) => lookup(tr as unknown as Partial<Record<string, string>>, key, fallback);

const COLORS: Record<string, string> = { T: '#1565c0', R: '#c62828', A: '#2e7d32' };

function legacyPlot(result: MonteCarloReportRun, tr: Translation): Plot {
  const toPct = (values: number[]) => values.map(value => value != null ? value * 100 : null);
  return {
    x: result.lambda,
    axis: { xLabel: tt(tr, 'wavelengthNm', 'Wavelength, nm'), xUnit: (tr.analysisLocale ?? en).units.nm, yLabel: `${result.char} (%)`, yUnit: '%', min: 0, max: 100 },
    spread: {
      x: result.lambda,
      theory: toPct(result.theory), mean: toPct(result.mean), stdev: toPct(result.stdev),
      envLower: toPct(result.envLower), envUpper: toPct(result.envUpper),
    },
    band: { lower: toPct(result.lower), upper: toPct(result.upper) },
    k: result.settings.corridorSigma, color: COLORS[result.char] ?? '#1565c0', field: false,
  };
}

function viewPlot(entry: CompletedMonteCarloView, tr: Translation, envelope: boolean): Plot {
  const { view, spread, corridorSigma: k } = entry;
  const axis = monteCarloViewAxis(view, tr.analysisLocale ?? en, spread);
  const [min, max] = entry.yRange ?? monteCarloDelayRange(entry, k, envelope)?.range ?? [null, null];
  const reference = view.kind === 'delay' ? (view.quantity === 'phase' ? spread.referenceNm : view.referenceNm) : undefined;
  const guides = reference == null ? spread.layerBounds : [reference];
  return {
    axis: { ...axis, min: min ?? axis.min, max: max ?? axis.max }, spread, x: monteCarloPlotX(view, spread.x),
    band: monteCarloCorridor(spread, view, k), k,
    color: view.kind === 'spectrum' ? COLORS[view.char]! : '#1565c0', field: view.kind === 'field', guides,
  };
}

function plot({ x, spread, axis, band, k, color, guides }: Plot, settings: Settings, tr: Translation) {
  const height = plotHeight(settings.plot);
  if (height <= 0) return '';
  const series = [
    { x, y: spread.theory, color, label: tt(tr, 'mcNominal', 'design') },
    { x, y: spread.mean, color: '#555555', label: tt(tr, 'mcMean', 'mean'), dash: '4 3' },
    { x, y: band.lower, color: '#888888', label: `−${k}σ`, dash: '1 3' },
    { x, y: band.upper, color: '#888888', label: `+${k}σ`, dash: '1 3' },
  ];
  if (settings.envelope) {
    series.push({ x, y: spread.envLower, color: '#bbbbbb', label: tt(tr, 'mcMin', 'min') },
                { x, y: spread.envUpper, color: '#bbbbbb', label: tt(tr, 'mcMax', 'max') });
  }
  return `<div class="tf-plot">${lineChartSVG({
    width: 720, height, series: series.map(curve => ({ ...curve, breakAtGaps: true })),
    xLabel: axis.xLabel, yLabel: axis.yLabel, yMin: axis.min, yMax: axis.max, xGuides: guides,
  })}</div>`;
}

function indicesForTable({ field, spread }: Plot, step: number) {
  if (!field) return stepIndices(spread.x, step);
  const stride = Math.max(1, Math.round(step));
  const boundaries = new Set(spread.layerBounds);
  return spread.x.flatMap((x, i) => i % stride === 0 || boundaries.has(x) || i === spread.x.length - 1 ? [i] : []);
}

function statsTable(data: Plot, settings: Settings, tr: Translation) {
  if (!(settings.tableStep > 0)) return '';
  const { axis, band, k, spread, x } = data;
  const labels = [tt(tr, 'mcNominal', 'design'), tt(tr, 'mcMean', 'mean'), 'σ', `−${k}σ`, `+${k}σ`];
  if (settings.envelope) labels.push(tt(tr, 'mcMin', 'min'), tt(tr, 'mcMax', 'max'));
  const headers = [axis.xLabel, ...labels.map(label => `${label}, ${axis.yUnit}`)];
  if (spread.validCounts) headers.push(tt(tr, 'mcValidTrials', 'Valid trials'));
  const format = (v: number | null | undefined) => v == null || !Number.isFinite(v) ? DASH : String(Number(v.toPrecision(7)));
  const rows = indicesForTable(data, settings.tableStep).map(i => {
    const cells = [x[i], spread.theory[i], spread.mean[i], spread.stdev[i], band.lower[i], band.upper[i]];
    if (settings.envelope) cells.push(spread.envLower[i], spread.envUpper[i]);
    if (spread.validCounts) cells.push(spread.validCounts[i]);
    return cells.map(format);
  });
  return table(headers.map(escapeHtml), rows, { align: headers.map(() => 'r') });
}

export function monteCarloPlotContent(result: MonteCarloReportRun, view: CompletedMonteCarloView | null, settings: Settings, tr: Translation) {
  const curves = view ? viewPlot(view, tr, Boolean(settings.envelope)) : legacyPlot(result, tr);
  return { chart: plot(curves, settings, tr), table: statsTable(curves, settings, tr) };
}
