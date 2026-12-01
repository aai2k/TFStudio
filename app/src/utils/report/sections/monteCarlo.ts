/**
 * Monte-Carlo block: the last run the Monte-Carlo window made for the design.
 * The nominal curve, mean and ±kσ corridor, with statistics at each plotted
 * coordinate and the specification yield from the same trials.
 *
 * Every figure comes from the run itself: its trials, seed, error settings,
 * corridor width and geometry. What the window is set to now can differ and is
 * never read.
 */

import { escapeHtml } from '../svgChart.js';
import {
  num, deg, tt as lookup, polText, blockTitle, wrap, table, note, subtitleOf,
} from './format.js';
import { monteCarloPlotContent } from './monteCarloPlot.js';
import type { MonteCarloReportTranslation as Translation } from './monteCarloPlot.js';
import { blockData } from './otherSections.js';
import { yieldBand } from '../../physics/errorAnalysis/mcResult.js';
import {
  describeReportMonteCarloView, monteCarloReportSide, monteCarloReportViewName,
} from '../reportData/monteCarlo.js';
import en from '../../../constants/locales/en.js';
import { coneText } from '../../../components/SurfaceModeBar.js';
import type { CompletedMonteCarloView } from '../../../components/windows/analysis/errorAnalysis/monteCarloTypes.js';
import type { MonteCarloReportRun, MonteCarloReportSelection, selectReportMonteCarlo } from '../reportData/monteCarlo.js';

type Settings = { plot?: string; envelope?: boolean; tableStep: number } & MonteCarloReportSelection;
type Context = { tr: Translation; settings: Settings; data: { blocks: Record<string, unknown> }; block: { id: string }; designName?: string; designLabel?: string };
const tt = (tr: Translation, key: string, fallback: string) => lookup(tr as unknown as Partial<Record<string, string>>, key, fallback);

function savedCone(result: MonteCarloReportRun, view: CompletedMonteCarloView | null, locale: typeof en) {
  if (view && view.view.kind !== 'spectrum') return null;
  const { snapshot } = result;
  const environment = snapshot?.environments?.list.find(entry => entry.id === view?.environment.id);
  const design = environment && 'design' in environment ? environment.design : snapshot?.design;
  const cone = design && 'cone' in design ? design.cone : undefined;
  return coneText(typeof cone === 'object' && cone ? { cone } : null, locale);
}

function runFacts(result: MonteCarloReportRun, tr: Translation, view: CompletedMonteCarloView | null) {
  const run = result.settings;
  const dist = tr.mcDistribution?.[run.distribution as keyof typeof en.report.mcDistribution] || run.distribution;
  const locale = tr.analysisLocale ?? en;
  const analysis = locale.errorAnalysis;
  const magnitude = run.distribution === 'gaussian' ? 'σ' : '±';
  const parts = [
    typeof tr?.mcTrials === 'function' ? tr.mcTrials(result.nTrials) : `${result.nTrials} trials`,
    (tr.mcThickness ?? en.report.mcThickness)(run.rmsRelPct, run.rmsAbsNm, magnitude),
  ];
  if (run.rmsReN > 0 || run.rmsImN > 0) {
    parts.push((tr.mcIndex ?? en.report.mcIndex)(run.rmsReN, run.rmsImN, magnitude));
  }
  if (dist) parts.push(dist);
  if (result.snapshot?.options.perMaterialErrors) parts.push(analysis.perMaterial);
  if (result.snapshot?.options.keepOpticalThickness) parts.push(analysis.keepOPT);
  if (!view) parts.push(`${tt(tr, 'aoi', 'AOI')} ${deg(run.theta ?? 0)}°`, polText(tr, run.polarization || 'avg'));
  const cone = savedCone(result, view, locale);
  if (cone) parts.push(cone);
  if (result.seed != null) {
    parts.push(typeof tr?.mcSeed === 'function' ? tr.mcSeed(result.seed) : `seed ${result.seed}`);
  }
  return parts.map(escapeHtml).join(' · ');
}

function specSummary(spec: MonteCarloReportRun['spec'], tr: Translation) {
  if (!spec || spec.yield == null) return '';
  const line = typeof tr?.mcYield === 'function'
    ? tr.mcYield(spec.passCount, spec.evaluated, num(spec.yield * 100, 1))
    : `Specification met in ${spec.passCount} of ${spec.evaluated} trials (${num(spec.yield * 100, 1)} %)`;
  const parts = [line];
  if (spec.yieldInterval) {
    const [low, high] = spec.yieldInterval.map(v => num(v * 100, 1));
    parts.push(typeof tr?.mcYieldInterval === 'function' ? tr.mcYieldInterval(low!, high!) : `95 % interval ${low}–${high} %`);
  }
  const cls = ({ pass: 'tf-pass', warn: 'tf-warn', fail: 'tf-fail' } as Record<string, string>)[yieldBand(spec.yield) as string] || '';
  let html = `<p class="tf-verdict ${cls}">${parts.map(escapeHtml).join(' · ')}</p>`;
  const perQualifier = (spec.perQualifier || []).filter(q => q.failRate > 0);
  if (perQualifier.length) {
    html += table([escapeHtml(tt(tr, 'requirement', 'Requirement')), escapeHtml(tt(tr, 'mcFailRate', 'Fail rate'))],
      perQualifier.map(q => [escapeHtml(q.label), `${num(q.failRate * 100, 1)} %`]), { align: ['l', 'r'] });
  }
  return html;
}

export function buildMonteCarlo(ctx: Context) {
  const { tr, settings } = ctx;
  const title = blockTitle(tr, 'monteCarlo', 'Monte Carlo');
  const { d, fail } = blockData<ReturnType<typeof selectReportMonteCarlo>>(ctx, 'monteCarlo', title);
  if (fail) return fail;
  const { result, view, legacy, coatingChanged } = d!;
  const locale = tr.analysisLocale ?? en;
  const name = monteCarloReportViewName(settings.mcView ?? 'spectrum', locale.report.window);
  const subtitle = subtitleOf(ctx, escapeHtml(name));
  if (!result) {
    const missing = settings.mcViewKey ? (tr.window ?? en.report.window).mcUnavailableResult : tt(tr, 'mcNoRun', en.report.mcNoRun);
    return wrap('monteCarlo', title, note(escapeHtml(missing)), { subtitle });
  }
  if (!view && !legacy) {
    const side = settings.mcSide ? monteCarloReportSide(settings.mcSide, locale.report.window) : null;
    const selection = [name, side].filter(Boolean).join(' · ');
    const missing = (tr.mcNoView ?? en.report.mcNoView)(selection);
    return wrap('monteCarlo', title, note(escapeHtml(missing)), { subtitle });
  }
  const { chart, table: results } = monteCarloPlotContent(result, view, settings, tr);
  const source = result.snapshot?.design;
  const provenance = source ? note(escapeHtml((tr.mcSnapshot ?? en.report.mcSnapshot)(source.name || locale.report.design))) : '';
  const warning = coatingChanged ? `<p class="tf-verdict tf-warn">${escapeHtml(tr.mcChangedCoating ?? en.report.mcChangedCoating)}</p>` : '';
  const inner = provenance + warning + chart
    + (view ? note(escapeHtml(describeReportMonteCarloView(view, locale))) : '') + note(runFacts(result, tr, view))
    + specSummary(result.spec, tr)
    + results;
  return wrap('monteCarlo', title, inner, { subtitle, breakable: settings.tableStep > 0 });
}
