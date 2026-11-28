import type { ComponentProps, ComponentType, ReactNode } from 'react';
import type { LineSeriesOption, ScatterSeriesOption } from 'echarts';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type { Cycle } from './sessionState.js';
declare const React: typeof import('react');
type Locale = typeof en;
type Pool = Omit<ComponentProps<typeof SynthesisSidebarFrame>['poolProps'], 'labels' | 'warnLabel' | 'c' | 'running'>;
type View = { c: Palette; t: Locale };
/**
 * Presentational panels for the Gradual Evolution window.
 *
 * Thin wrappers over the shared synthesis shell (synthesisShell.js): the control
 * bar and sidebar build GE's own metrics/settings and delegate the common frame
 * to the shell; the trend chart and cycles table reuse the shared synthesis
 * primitives. All state arrives via props.
 */

import {
    SynthesisControlBar, SynthesisSidebarFrame, makeRowHelpers,
} from '../synthesisShared/synthesisShell.js';
import { SynthesisHistoryTable, ChartSurface, PpefNote, settingNoteStyle } from '../synthesisShared/synthesisHelpers.js';
import { groupRowsByRun, RUN_COLORS } from '../synthesisShared/runBlocks.js';
import { cartesianOption, horizontalLegend, lineSeries, scatterSeries, valueAxis } from '../../../ui/chartOptions.js';
import {
    getSynthesisInnerEngine, setSynthesisInnerEngine,
    getSynthesisCandMode, setSynthesisCandMode,
    getSynthesisSeedMode, setSynthesisSeedMode,
    getSynthesisConsolidate, setSynthesisConsolidate,
    getSynthesisConsolidateTol, setSynthesisConsolidateTol,
    getSynthesisSmartSeed, setSynthesisSmartSeed,
    getThreadCount, setThreadCount, threadSelectOptions,
    getNeedleSensMode, setNeedleSensMode,
} from '../../../../utils/synthesis/synthesisConfig.js';

const { createElement: h } = React;
const HistoryTable = SynthesisHistoryTable as unknown as ComponentType<Omit<ComponentProps<typeof SynthesisHistoryTable>, 'rows' | 'onRestore' | 'typeColumn' | 'labels'> & { rows: Cycle[]; onRestore: (cycle: Cycle) => void; labels: Record<string, unknown>; typeColumn?: { header: string; render: (cycle: Cycle) => ReactNode } }>;

// ── MF trend chart ────────────────────────────────────────────────────────────
// Log MF vs generation, with GE-step insertions marked as triangles.
export function MFTrendChart({ cycles, c, theme: _theme, emptyMsg, t }: View & { cycles: Cycle[]; theme: string; emptyMsg: string }) {
    const buildOption = () => {
        const geCycles = cycles.filter(cy => cy.type === 'ge');
        // One line per Run press: cycles are numbered within their run, so a
        // single line would fold the runs on top of each other.
        const series: (LineSeriesOption | ScatterSeriesOption)[] = groupRowsByRun(cycles).map((group, i) => lineSeries({
            x: group.rows.map(row => row.genNum), y: group.rows.map(row => row.mf),
            name: group.runNum == null ? 'MF' : t.gradualEvolution.runSeparator(group.runNum),
            color: RUN_COLORS[i % RUN_COLORS.length], width: 1.5,
            symbol: 'circle', symbolSize: 5,
        }));
        if (geCycles.length) {
            series.push(scatterSeries({
                data: geCycles.map(cycle => ({ value: [cycle.genNum, cycle.mf], geStep: cycle.geStep })),
                name: t.gradualEvolution.geStepSeries, color: '#ff7043', symbol: 'triangle', symbolSize: 8,
            }));
        }
        return cartesianOption({
            colors: c,
            grid: { left: 54, right: 8, top: 24, bottom: 30 },
            legend: horizontalLegend({ color: c.text, top: 0 }),
            xAxis: valueAxis({ name: t.gradualEvolution.genAxis, color: c.text, gridColor: c.border, nameGap: 24 }),
            yAxis: { ...valueAxis({ name: 'MF', color: c.text, gridColor: c.border, nameGap: 34 }), type: 'log' },
            series,
        });
    };
    return h(ChartSurface, {
        buildOption, hasData: cycles.length > 0, empty: emptyMsg,
        c,
    });
}

// ── Control bar ───────────────────────────────────────────────────────────────
export function ControlBar({ running, generation, layerCount, mf, mfBest, geSteps,
                             canReset, onRun, onStop, onReset, onResetSide, onBest,
                             onClearHistory, hasHistory, statusMsg, design, t, c }: View & { running: boolean; generation: number; layerCount: number; mf: number | null; mfBest: number | null; geSteps: number; canReset: boolean; onRun: () => void; onStop: () => void; onReset: () => void; onResetSide?: (side: string) => void; onBest: () => void; onClearHistory?: () => void; hasHistory?: boolean; statusMsg: string; design: SavedDesign }) {
    const tg = t.gradualEvolution;
    const showBest = mfBest != null;
    const metrics = [
        `${tg.genLabel} `,
        h('b', { style: { color: c.text } }, generation),
        `  ${tg.layersLabel} `,
        h('b', { style: { color: c.text } }, layerCount),
        `  ${tg.geStepLabel} `,
        h('b', { style: { color: c.warning } }, geSteps),
        mf != null && `  ${tg.mfLabel} `,
        mf != null && h('b', { style: { color: c.text } }, mf.toFixed(6)),
        // The separator sits outside the fixed-width Best slot: a space at the
        // start of an inline-block is not rendered.
        '  ',
        h('span', {
            'data-synthesis-best': true,
            style: {
                display: 'inline-block', width: 94, whiteSpace: 'nowrap',
                visibility: showBest ? 'visible' : 'hidden',
            },
        }, showBest ? `${tg.bestLabel} ` : '\u00a0',
        showBest && h('span', { style: { color: c.success } }, mfBest.toFixed(6))),
    ];
    return h(SynthesisControlBar, {
        running, canReset, onRun, onStop, onReset, onBest, onResetSide,
        onClearHistory, hasHistory,
        design, c, t,
        labels: { run: tg.run, stop: tg.stop, reset: tg.reset, best: tg.best, clearHistory: tg.clearHistory },
        metrics, statusMsg, noOperandsLabel: tg.noOperands,
        statusColor: running ? (c.accent || '#ffa726') : c.textDim,
    });
}

// ── Material pool + settings left sidebar ─────────────────────────────────────
export function LeftSidebar({ catalogs, selectedCats, onToggleCat, onSelectAllCats, onClearCats,
                       excludedMats, onToggleMat,
                       maxLayers, maxGeCycles, targetMF,
                       dlsIter, dMin, maxMNT, deepSearch, operands,
                       onMaxLayers, onMaxGeCycles, onTargetMF,
                       onDlsIter, onDMin, onDeepSearch,
                       running, c, t }: View & Pool & { running: boolean; maxLayers: number; maxGeCycles: number; targetMF: number; dlsIter: number; dMin: number; maxMNT: number; deepSearch: number; operands: SavedMeritOperand[] | null | undefined; onMaxLayers: (v: number) => void; onMaxGeCycles: (v: number) => void; onTargetMF: (v: number) => void; onDlsIter: (v: number) => void; onDMin: (v: number) => void; onDeepSearch: (v: number) => void }) {
    const tg = t.gradualEvolution;
    const { numRow, selRow, chkRow } = makeRowHelpers({ c, running });
    // The smart starting design replaces the seed, which Preserve bulk keeps.
    const [seedMode, setSeedMode] = React.useState(getSynthesisSeedMode);
    const smartSeedUnavailable = seedMode === 'preserve-bulk';

    const everyday = [
        h(PpefNote, { operands, c, t }),
        numRow(tg.maxLayers, maxLayers, v => onMaxLayers(Math.max(1, Math.round(v))), 1),
        numRow(tg.targetMF,  targetMF,  v => onTargetMF(Math.max(0, v)),              0),
        // Min thickness is an everyday knob (it sets the needle/prune floor AND
        // couples to the MNT merit term) — kept visible, not buried in Advanced.
        numRow(tg.dMin,          dMin,          v => onDMin(Math.max(0.1, v)),                   0.1),
        (maxMNT > 0 && Math.abs(dMin - maxMNT) > 1e-6)
            ? h('div', {
                style: settingNoteStyle(c)
              }, tg.mntHint(+maxMNT.toFixed(3)))
            : null,
        // Smart starting design: generate + refine canonical AR seeds on the
        // worker pool at run start, begin from the best (incl. current design).
        chkRow(tg.smartSeed, () => getSynthesisSmartSeed('ge'), (v) => setSynthesisSmartSeed(v, 'ge'),
            smartSeedUnavailable ? tg.smartSeedRefineOnly(t.settings.synthSeedMode, t.settings.synthSeedRefine) : tg.smartSeedHelp,
            smartSeedUnavailable),
        chkRow(tg.deepSearch, () => !!deepSearch, (v) => onDeepSearch(v ? 1 : 0), tg.deepSearchHelp),
    ];

    const advanced = [
        numRow(tg.dlsIter,       dlsIter,       v => onDlsIter(Math.max(1, Math.round(v))),     1),
        numRow(tg.maxGeCycles,   maxGeCycles,   v => onMaxGeCycles(Math.max(1, Math.round(v))),  1),
        selRow(t.settings.synthesisEngine, () => getSynthesisInnerEngine('ge'), (v) => setSynthesisInnerEngine('ge', v),
            [['dls', t.settings.synthEngineDLS], ['cg', t.settings.synthEngineCG],
             ['newton', t.settings.synthEngineNewton], ['newton-cg', t.settings.synthEngineNewtonCG],
             ['sqp', t.settings.synthEngineSQP], ['trust-region', t.settings.synthEngineTrustRegion]]),
        selRow(t.settings.synthCandSearch, getSynthesisCandMode, setSynthesisCandMode,
            [['fast', t.settings.synthCandFast], ['balanced', t.settings.synthCandBalanced], ['thorough', t.settings.synthCandThorough]]),
        selRow(t.settings.needleSens, getNeedleSensMode, setNeedleSensMode,
            [['off', t.settings.needleSensOff], ['light', t.settings.needleSensLight], ['medium', t.settings.needleSensMedium], ['aggressive', t.settings.needleSensAggressive]]),
        selRow(t.settings.threads, () => String(getThreadCount()), (v) => setThreadCount(parseInt(v, 10)), threadSelectOptions(t), t.settings.threadsHint),
        selRow(t.settings.synthSeedMode, getSynthesisSeedMode, (v) => { setSynthesisSeedMode(v); setSeedMode(v); },
            [['refine', t.settings.synthSeedRefine], ['preserve-bulk', t.settings.synthSeedPreserveBulk]]),
        selRow(tg.consolidate, () => getSynthesisConsolidate() ? '1' : '0', v => setSynthesisConsolidate(v === '1'),
            [['1', tg.consolidateOn], ['0', tg.consolidateOff]]),
        numRow(tg.consolidateTol, +(getSynthesisConsolidateTol() * 100).toFixed(1),
            v => setSynthesisConsolidateTol(Math.max(0, v) / 100), 0),
    ];

    return h(SynthesisSidebarFrame, {
        sessionKey: 'gradual-evolution',
        c,
        poolProps: {
            catalogs, selectedCats, onToggleCat, onSelectAllCats, onClearCats,
            excludedMats, onToggleMat, running, c,
            labels: { materialPool: tg.materialPool, poolAll: tg.poolAll, poolClear: tg.poolClear },
            warnLabel: t.pool.warn,
        },
        settingsLabel: tg.settings, advancedLabel: tg.advanced,
        everyday, advanced,
    });
}

// GE's row types in the CyclesTable's type column: badge colour and label. A
// Needle row, the type missing here, takes the theme accent.
const TYPE_BADGES: Record<string, { color: string; label: (tg: Locale["gradualEvolution"]) => string }> = {
    ge:       { color: '#ff7043', label: tg => tg.typeGE },
    clean:    { color: '#66bb6a', label: tg => tg.typeClean },
    seed:     { color: '#ffb300', label: tg => tg.typeSeed },
    baseline: { color: '#78909c', label: tg => tg.typeBaseline },
    refine:   { color: '#7e57c2', label: tg => tg.typeRefine },
    perturb:  { color: '#26a69a', label: tg => tg.typePerturb },
};
function badgeBg(cy: Cycle, c: Palette) {
    const badge = TYPE_BADGES[cy.type || ""];
    return badge ? `${badge.color}44` : `${c.accent || '#1e88e5'}33`;
}
function badgeColor(cy: Cycle, c: Palette) {
    return TYPE_BADGES[cy.type || ""]?.color || c.accent || '#42a5f5';
}
function badgeLabel(cy: Cycle, tg: Locale["gradualEvolution"]) {
    return TYPE_BADGES[cy.type || ""]?.label(tg) || tg.typeNeedle;
}
function renderTypeBadge(cy: Cycle, tg: Locale["gradualEvolution"], c: Palette) {
    return h('span', {
        style: {
            padding: '1px 5px', borderRadius: 3, fontSize: 10,
            background: badgeBg(cy, c), color: badgeColor(cy, c), fontWeight: 600,
        }
    }, badgeLabel(cy, tg));
}

// ── Cycles table ──────────────────────────────────────────────────────────────
export function CyclesTable({ cycles, bestMF, onRestore, showSide, c, t }: View & { cycles: Cycle[]; bestMF: number; onRestore: (cycle: Cycle) => void; showSide: boolean }) {
    const tg = t.gradualEvolution;
    return h(HistoryTable, {
        rows: cycles, bestMF, onRestore, showSide, c,
        labels: {
            noGens: tg.noGens, genCol: tg.genCol, layersCol: tg.layersCol,
            mfCol: tg.mfCol, omfCol: tg.omfCol, totCol: tg.totCol, timeCol: tg.timeCol,
            dMFCol: tg.dMFCol, matCol: tg.matCol, restore: tg.restore,
            runSeparator: tg.runSeparator,
            sideCol: t.synthesisShell.sideCol, sideFront: t.synthesisShell.sideFront, sideBack: t.synthesisShell.sideBack,
        },
        // GE's extra Needle/GE "type" badge column (inserted after Side).
        typeColumn: {
            header: tg.typeCol,
            render: (cy: Cycle) => renderTypeBadge(cy, tg, c),
        },
    });
}
