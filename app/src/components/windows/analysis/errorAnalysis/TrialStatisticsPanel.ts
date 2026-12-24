import { environmentLabel } from '../../design/environments/currentEnvironment.js';
import { formatYieldInterval, tableStyles, yieldColor } from './ui.js';
import { trialViewSummary } from './trialViewSummary.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { CSSProperties } from 'react';
import type { CompletedMonteCarloView, MonteCarloResult, MonteCarloSpec, MonteCarloYield, MonteCarloEnvironment } from './monteCarloTypes.js';
import type { buildLayerStatistics, buildSpectralSpread } from './trialModel.js';
declare const React: typeof import('react');
type Words = typeof en.errorAnalysis;
type Units = typeof en.units;
type Stats = ReturnType<typeof buildLayerStatistics>;
type Spread = ReturnType<typeof buildSpectralSpread>;
type Common = { c: Palette; ea: Words };
type Table = { th: CSSProperties; td: CSSProperties };

const { createElement: h } = React;

const yieldText = (share: MonteCarloYield) => (share.yield == null ? '—' : `${(share.yield * 100).toFixed(1)}%  (${share.passCount}/${share.evaluated})`);

// On a design with environments, each environment's own yield: the share of
// trials whose checks judged there all pass there.
function EnvironmentYields({ environments, c, ea }: Common & { environments?: (MonteCarloEnvironment & MonteCarloYield)[] }) {
    if (!environments?.length) return null;
    return environments.map(env => h(StatRow, {
        key: env.id, c, label: ea.environmentYield(environmentLabel(env as { name?: string }, env.number)),
        title: ea.environmentYieldTip, value: yieldText(env), color: yieldColor(c, env.yield),
    }));
}

function StatRow({ c, label, value, color, title }: { c: Palette; label: string; value: string; color?: string; title?: string }) {
    return h('div', {
        title,
        style: { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '3px 0', borderBottom: `1px solid ${c.border}55` }
    },
        h('span', { style: { color: c.textDim, fontSize: 12 } }, label),
        h('span', { style: { color: color || c.text, fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }, value),
    );
}

function WorstRequirements({ c, ea, sp, offenders, th, td }: Common & Table & { sp: MonteCarloSpec | null; offenders: MonteCarloSpec['perQualifier'] }) {
    if (!sp) return null;
    if (offenders.length === 0) {
        return h('div', { style: { fontSize: 12, color: c.success, padding: '3px 0' } },
            ea.allReqsPass || 'All requirements pass in every trial');
    }
    return h('table', { style: { width: '100%', borderCollapse: 'collapse', marginTop: 2 } },
        h('thead', null, h('tr', null,
            h('th', { style: { ...th, textAlign: 'left' } }, ea.colReq || 'Requirement'),
            h('th', { style: th }, ea.colFailRate || 'Fail rate'),
        )),
        h('tbody', { className: 'tf-copyable' }, offenders.map((qualifier, i) => h('tr', {
            key: i, style: { background: i % 2 ? c.panel + '44' : 'transparent' }
        },
            h('td', { style: { ...td, textAlign: 'left', color: c.text } }, qualifier.label),
            h('td', { style: { ...td, color: '#ef5350', fontWeight: 600 } }, `${(qualifier.failRate * 100).toFixed(0)}%`),
        ))),
    );
}

function WorstLayers({ c, ea, units, layers, haveFails, th, td }: Common & Table & { units: Units; layers: Stats['byRms']; haveFails: boolean }) {
    if (layers.length === 0) return null;
    return h('table', { style: { width: '100%', borderCollapse: 'collapse', marginTop: 2 } },
        h('thead', null, h('tr', null,
            h('th', { style: { ...th, textAlign: 'left' } }, ea.colLayer || 'Layer'),
            h('th', { style: { ...th, textAlign: 'left' } }, ea.colMaterial || 'Material'),
            h('th', { style: th }, ea.colRmsD || 'RMS Δd'),
            haveFails && h('th', { style: th, title: ea.colFailDTip || 'Mean |Δd| in failing trials' }, ea.colFailD || 'Δ̄ fail'),
            haveFails && h('th', { style: th, title: ea.colPassDTip || 'Mean |Δd| in passing trials' }, ea.colPassD || 'Δ̄ pass'),
        )),
        h('tbody', { className: 'tf-copyable' }, layers.map((layer, i) => h('tr', {
            key: i, style: { background: i % 2 ? c.panel + '44' : 'transparent' }
        },
            h('td', { style: { ...td, textAlign: 'left', color: c.text } }, layer.label),
            h('td', { style: { ...td, textAlign: 'left', color: c.textDim } },
                h('span', {
                    title: layer.material || '',
                    style: { display: 'inline-block', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }
                }, layer.material || '—')),
            h('td', { style: { ...td, color: c.text } }, `${layer.rms.toFixed(2)} ${units.nm}`),
            haveFails && h('td', {
                style: { ...td, color: layer.offender > 1e-6 ? '#ffb74d' : c.textDim, fontWeight: layer.offender > 1e-6 ? 600 : 400 }
            }, `${layer.meanFail.toFixed(2)}`),
            haveFails && h('td', { style: { ...td, color: c.textDim } }, `${layer.meanPass.toFixed(2)}`),
        ))),
    );
}

function OverviewStatistics({ result, label, corridorSigma, blockLbl, c, ea }: Common & { result: MonteCarloResult; label: string; corridorSigma: number; blockLbl: CSSProperties }) {
    const sp = result.spec;
    const yieldCol = yieldColor(c, sp?.yield);
    return h(React.Fragment, null,
        h('div', { style: blockLbl }, ea.statsOverview || 'Overview'),
        h(StatRow, { c, label: ea.trialsDone || 'Trials', value: String(result.nTrials) }),
        label && h(StatRow, { c, label: ea.statCharacteristic, value: label }),
        corridorSigma != null && h(StatRow, { c, label: ea.statCorridor || 'Corridor', value: `±${corridorSigma}σ` }),
        sp && h(StatRow, {
            c, label: ea.specYield || 'Spec yield',
            value: yieldText(sp),
            color: yieldCol,
        }),
        sp?.yieldInterval && h(StatRow, {
            c, label: ea.yieldInterval, title: ea.yieldIntervalTip,
            value: formatYieldInterval(sp.yieldInterval, 1),
        }),
        h(EnvironmentYields, { environments: sp?.environments, c, ea }),
        result.seed != null && h(StatRow, {
            c, label: ea.seed, title: ea.seedTip, value: String(result.seed),
        }),
    );
}

function SpreadStatistics({ spread, blockLbl, c, ea, format, xUnit }: Common & { spread: Spread; blockLbl: CSSProperties;
    format: (value: number | null | undefined) => string; xUnit: string }) {
    return h(React.Fragment, null,
        h('div', { style: blockLbl }, ea.statsSpread),
        h(StatRow, { c, label: ea.statMeanSigma, value: format(spread.meanSig) }),
        h(StatRow, {
            c, label: ea.statPeakSigma,
            value: `${format(spread.maxSig)}${spread.maxLam != null ? `  @ ${Number(spread.maxLam.toPrecision(6))} ${xUnit}` : ''}`,
        }),
        h(StatRow, {
            c, label: ea.statCorridorWidth,
            value: format(spread.meanWidth),
        }),
    );
}

function WorstLayersSection({ layers, haveFails, blockLbl, th, td, c, ea, units }: Common & Table & { layers: Stats['byRms']; haveFails: boolean; blockLbl: CSSProperties; units: Units }) {
    return h(React.Fragment, null,
        layers.length > 0 && h('div', {
            style: blockLbl,
            title: haveFails
                ? (ea.worstLayersTip || 'Layers whose thickness deviates more in failing trials than passing ones — the likely culprits.')
                : (ea.worstLayersRmsTip || 'Layers with the largest RMS thickness deviation across all trials.'),
        }, haveFails
            ? (ea.worstLayers || 'Worst layers (failure-correlated)')
            : (ea.worstLayersRms || 'Most-perturbed layers (RMS Δd)')),
        h(WorstLayers, { c, ea, units, layers, haveFails, th, td }),
    );
}

export function TrialStatisticsPanel({ result, selectedView, stats, spread, corridorSigma, c, ea, t, units }: Common & {
    result: MonteCarloResult; selectedView?: CompletedMonteCarloView; stats: Stats; spread: Spread; corridorSigma: number; t: typeof en; units: Units;
}) {
    const { th, td } = tableStyles(c);
    const blockLbl: CSSProperties = { fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, color: c.textDim, margin: '4px 0 2px' };
    const sp = result.spec;
    const offenders = ((sp && sp.perQualifier) || [])
        .filter((qualifier) => qualifier.failRate > 0)
        .sort((a, b) => b.failRate - a.failRate);
    const haveFails = stats.nFailTrials > 0;
    const layers = (haveFails ? stats.byOffender : stats.byRms).slice(0, 12);
    const summary = trialViewSummary({ result, selectedView, legacy: spread, corridorSigma, t });

    return h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 14px' } },
        h(OverviewStatistics, { result, label: summary.label, corridorSigma, blockLbl, c, ea }),
        summary.spread && h(SpreadStatistics, { spread: summary.spread, blockLbl, c, ea, format: summary.format, xUnit: summary.xUnit }),
        sp && h('div', { style: blockLbl }, ea.worstReqs || 'Worst requirements'),
        h(WorstRequirements, { c, ea, sp, offenders, th, td }),
        h(WorstLayersSection, { layers, haveFails, blockLbl, th, td, c, ea, units }),
    );
}
