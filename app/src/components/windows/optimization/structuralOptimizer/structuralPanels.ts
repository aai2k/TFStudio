import type { ComponentProps, ComponentType, ReactNode, ChangeEvent } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type { Row as RunRow, Trend } from './windowRun.js';
import type { SavedDesign, SavedMeritOperand } from '../../../../utils/io/newDesign.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type Locale = typeof en;
type View = { c: Palette; t: Locale };
type Pool = Omit<ComponentProps<typeof SynthesisSidebarFrame>['poolProps'], 'labels' | 'warnLabel' | 'c' | 'running'>;
type Row = RunRow & { id?: string; seed?: number | null; kind?: string };
type Metrics = { ts: Locale['structural']; c: Palette; running: boolean; deepMode: boolean; iter: number; maxIter: number; reheats: number; temp: number | null; accRate: number | null; layerCount: number; mf: number | null; mfBest: number | null };
/**
 * Presentational panels for the Structural Optimizer window.
 *
 * The control bar and sidebar provide Structural Optimizer metrics and settings;
 * the trend and history views use the common synthesis presentation primitives.
 */

import {
    SynthesisControlBar, SynthesisSidebarFrame, makeRowHelpers,
} from '../synthesisShared/synthesisShell.js';
import {
    SynthesisHistoryTable, TopDesignsPanel as SharedTopDesignsPanel, ChartSurface, PpefNote, settingNoteStyle,
} from '../synthesisShared/synthesisHelpers.js';
import { cartesianOption, horizontalLegend, lineSeries, valueAxis } from '../../../ui/chartOptions.js';
import { MUTATION_KINDS } from '../../../../utils/synthesis/structuralOptimizer.js';
import {
    getSynthesisInnerEngine, setSynthesisInnerEngine,
    getSynthesisSmartSeed, setSynthesisSmartSeed,
    getThreadCount, setThreadCount, threadSelectOptions,
} from '../../../../utils/synthesis/synthesisConfig.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { DebouncedInput } from '../../../ui/DebouncedInput.js';
import { normalizeSeed } from '../../../../utils/physics/errorAnalysis/mcConfig.js';

const { createElement: h, useState } = React;
const TopPanel = SharedTopDesignsPanel as ComponentType<{ topDesigns: Row[]; bestMF: number; onRestore: (row: Row) => void; c: Palette; genPrefix: string; labels: { topDesigns: string; restore: string; runSeparator: (run: number) => string; layers: (count: number) => string } }>;
const History = SynthesisHistoryTable as ComponentType<Omit<ComponentProps<typeof SynthesisHistoryTable>, 'rows' | 'onRestore' | 'labels' | 'typeColumn'> & { rows: Row[]; onRestore: (row: Row) => void; labels: object; typeColumn?: { header: ReactNode; render: (row: Row) => ReactNode } }>;

// ── MF trend plot (best + current vs accepted iteration) ────────────────────────
export function TrendPlot({ trend, c, theme: _theme, t }: View & { trend: Trend[]; theme: string }) {
    const buildOption = () => {
        const iters = trend.map(p => p.iter);
        const series = [
            lineSeries({ x: iters, y: trend.map(p => p.cur), name: t.structural.curMF, color: '#90a4ae', width: 1, dash: 'dot' }),
            lineSeries({ x: iters, y: trend.map(p => p.best), name: t.structural.bestMF, color: '#ffa726', width: 1.8 }),
        ];
        // Log MF axis. When best/cur barely move, a bare log axis micro-zooms to a
        // hair-thin window with 7-digit tick labels; widen to a padded floor range so
        // "it's flat" reads clearly instead of as noise.
        const ys = trend.flatMap(p => [p.cur, p.best]).filter((v): v is number => v! > 0 && Number.isFinite(v));
        const yAxis = { ...valueAxis({ name: 'MF', color: c.text, gridColor: c.border, nameGap: 34 }), type: 'log' as const };
        if (ys.length) {
            const lo = Math.min(...ys), hi = Math.max(...ys);
            if (lo > 0 && hi / lo < 1.1) {
                const cen = Math.log10((lo + hi) / 2);
                yAxis.min = 10 ** (cen - 0.5);
                yAxis.max = 10 ** (cen + 0.5);
            }
        }
        return cartesianOption({
            colors: c,
            grid: { left: 58, right: 8, top: 24, bottom: 28 },
            legend: horizontalLegend({ color: c.text, top: 0 }),
            xAxis: valueAxis({ name: t.structural.iterAxis, color: c.text, gridColor: c.border, nameGap: 24 }),
            yAxis,
            series,
        });
    };
    return h(ChartSurface, {
        buildOption, hasData: trend.length > 0, empty: t.structural.noTrendYet,
        c,
    });
}

// ── Control bar ─────────────────────────────────────────────────────────────────
// Inline metrics readout (iteration, reheats, temperature, acceptance rate, layer
// count, current + best merit) spread into the shared control bar's readout span.
function controlBarMetrics({ ts, c, running, deepMode, iter, maxIter, reheats, temp, accRate, layerCount, mf, mfBest }: Metrics) {
    const strong = (v: ReactNode) => h('b', { style: { color: c.text } }, v);
    const showBest = mfBest != null;
    return [
        `${ts.iterLabel} `, strong(deepMode ? `${iter} ∞` : `${iter}/${maxIter}`),
        running && deepMode ? `  ${ts.reheatLabel} ` : '',
        running && deepMode ? strong(reheats) : '',
        running && temp != null ? `  ${ts.tempLabel} ` : '',
        running && temp != null ? strong(temp.toFixed(4)) : '',
        running && accRate != null ? `  ${ts.acceptLabel} ` : '',
        running && accRate != null ? strong(`${(accRate * 100).toFixed(0)}%`) : '',
        `  ${ts.layersLabel} `, strong(layerCount),
        mf != null && `  ${ts.mfLabel} `, mf != null && strong(mf.toFixed(6)),
        // The separator sits outside the fixed-width Best slot: a space at the
        // start of an inline-block is not rendered.
        '  ',
        h('span', {
            'data-synthesis-best': true,
            style: {
                display: 'inline-block', width: 94, whiteSpace: 'nowrap',
                visibility: showBest ? 'visible' : 'hidden',
            },
        }, showBest ? `${ts.bestLabel} ` : '\u00a0',
        showBest && h('span', { style: { color: c.success } }, mfBest.toFixed(6))),
    ];
}

export function ControlBar({ running, iter, maxIter, deepMode, reheats, temp, layerCount, mf, mfBest, accRate, canReset,
                             onRun, onStop, onReset, onBest,
                             onClearHistory, hasHistory, statusMsg, design, t, c }: View & Omit<Metrics, "ts" | "c"> & { omf?: number | null; omfBest?: number | null; canReset: boolean; onRun: () => void; onStop: () => void; onReset: () => void; onBest: () => void; onClearHistory?: () => void; hasHistory?: boolean; statusMsg: string; design: SavedDesign }) {
    const ts = t.structural;
    return h(SynthesisControlBar, {
        running, canReset, onRun, onStop, onReset, onBest, onClearHistory, hasHistory,
        design, c, t,
        labels: { run: ts.run, stop: ts.stop, reset: ts.reset, best: ts.best, clearHistory: ts.clearHistory },
        metrics: controlBarMetrics({ ts, c, running, deepMode, iter, maxIter, reheats, temp, accRate, layerCount, mf, mfBest }),
        statusMsg, noOperandsLabel: ts.noOperands,
        statusColor: running ? (c.accent || '#ffa726') : c.textDim,
    });
}

// ── Left sidebar: material pool + settings ──────────────────────────────────────
// Seed of the run's random stream: empty draws a fresh one, and a run leaves the
// seed it drew in the field, so pressing Run again replays it.
function seedRow({ ts, seed, onSeed, running, c }: { ts: Locale["structural"]; seed: number | null; onSeed: (v: number | null) => void; running: boolean; c: Palette }) {
    return h('div', {
        title: ts.seedTip,
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 },
    },
        h('span', { style: { fontSize: 11, color: c.textDim } }, ts.seed),
        h(DebouncedInput, {
            value: seed ?? '', disabled: running, placeholder: ts.seedRandom,
            onChange: (str) => { const v = String(str).trim(); onSeed(v === '' ? null : normalizeSeed(v)); },
            style: {
                width: 96, padding: '1px 4px', fontSize: 11, textAlign: 'right',
                background: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 2,
                opacity: running ? 0.5 : 1,
            },
        }));
}

// A note under Min thickness when the merit function's MNT row asks for
// another floor: a stricter one here holds every layer above what the merit
// function needs, and a looser one is raised to the MNT value at Run.
function mntHint({ dMin, maxMNT, ts, c }: { dMin: number; maxMNT: number; ts: Locale["structural"]; c: Palette }) {
    if (!(maxMNT > 0) || Math.abs(dMin - maxMNT) <= 1e-6) return null;
    const mnt = +maxMNT.toFixed(3);
    return h('div', {
        'data-structural-mnt-hint': true,
        style: settingNoteStyle(c),
    }, dMin > maxMNT ? ts.mntHintAbove(mnt) : ts.mntHintBelow(mnt));
}

export function LeftSidebar({ catalogs, selectedCats, onToggleCat, onSelectAllCats, onClearCats,
                       excludedMats, onToggleMat,
                       maxIter, targetMF, T0, jitterPct, refineIter, dMin, maxMNT, addMaxNm, maxLayers,
                       deepMode, onDeepMode, deepMaxMin, onDeepMaxMin,
                       kinds, onToggleKind, seed, onSeed, operands,
                       onMaxIter, onTargetMF, onT0, onJitter, onRefineIter, onDMin, onAddMax, onMaxLayers,
                       running, c, t }: View & Pool & { running: boolean; maxIter: number; targetMF: number; T0: number; jitterPct: number; refineIter: number; dMin: number; maxMNT: number; addMaxNm: number; maxLayers: number; deepMode: number; onDeepMode: (v: number) => void; deepMaxMin: number; onDeepMaxMin: (v: number) => void; kinds: Set<string>; onToggleKind: (v: string) => void; seed: number | null; onSeed: (v: number | null) => void; operands: SavedMeritOperand[] | null | undefined; onMaxIter: (v: number) => void; onTargetMF: (v: number) => void; onT0: (v: number) => void; onJitter: (v: number) => void; onRefineIter: (v: number) => void; onDMin: (v: number) => void; onAddMax: (v: number) => void; onMaxLayers: (v: number) => void }) {
    const ts = t.structural;
    const [engine, setEngine] = useState(getSynthesisInnerEngine('structural'));
    const [threads, setThreads] = useState(getThreadCount());
    const { numRow, chkRow } = makeRowHelpers({ c, running });
    // Structural's selects are inline + controlled (engine/threads mirror local
    // state so a change is reflected immediately). A string 5th arg sets the
    // row's tooltip.
    const selRow = (label: string, value: string, onChange: (v: string) => void, options: string[][], title?: string) =>
        h('div', { title: typeof title === 'string' ? title : undefined, style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 } },
            h('span', { style: { fontSize: 11, color: c.textDim } }, label),
            h('select', {
                value, disabled: running, onChange: (e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value),
                style: {
                    width: 110, padding: '1px 4px', fontSize: 11,
                    background: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 2,
                    opacity: running ? 0.5 : 1,
                }
            }, options.map(([val, lab]) => h('option', { key: val, value: val }, lab))));

    const everyday = [
        h(PpefNote, { operands, c, t }),
        numRow(ts.maxIter,  maxIter,  v => onMaxIter(Math.max(1, Math.round(v))), ts.maxIterHelp),
        numRow(ts.targetMF, targetMF, v => onTargetMF(Math.max(0, v))),
        numRow(ts.temp0,    T0,       v => onT0(Math.max(0, v)), ts.temp0Help),
        // Min thickness is an everyday knob (mutation/prune floor + MNT coupling).
        numRow(ts.dMin,     dMin,     v => onDMin(Math.max(0.1, v))),
        mntHint({ dMin, maxMNT, ts, c }),
        // Smart starting design: refine canonical AR seeds on the worker pool
        // at run start, begin from the best (incl. current design).
        chkRow(ts.smartSeed, () => getSynthesisSmartSeed('structural'), (v) => setSynthesisSmartSeed(v, 'structural'), ts.smartSeedHelp),
        // Deep mode: open-ended reheat/basin-hopping search. Controlled
        // (drives the control-bar ∞ + reheat display), so not via the chkRow helper.
        h('label', {
            title: ts.deepModeHelp,
            style: {
                display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4,
                cursor: running ? 'default' : 'pointer', fontSize: 11, color: c.text,
                userSelect: 'none', fontWeight: 600,
            }
        },
            h(Checkbox, {
                c, checked: !!deepMode, disabled: running,
                onChange: e => onDeepMode(e.target.checked ? 1 : 0),
            }),
            h('span', null, ts.deepMode)),

        // Mutation-kind toggles
        h('div', { style: { fontSize: 10, fontWeight: 700, color: c.textDim, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '8px 0 4px' } }, ts.mutations),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4 } },
            MUTATION_KINDS.map(k => {
                const on = kinds.has(k);
                return h('button', {
                    key: k, disabled: running, onClick: () => !running && onToggleKind(k),
                    title: (ts.kindHelp as Record<string, string>)[k],
                    style: {
                        padding: '1px 7px', fontSize: 10, borderRadius: 3, fontFamily: 'inherit',
                        border: `1px solid ${on ? (c.accent || '#ffa726') : c.border}`,
                        background: on ? `${c.accent || '#ffa726'}22` : 'transparent',
                        color: on ? c.text : c.textDim, cursor: running ? 'default' : 'pointer',
                        opacity: running ? 0.5 : 1,
                    }
                }, (ts.kindLabel as Record<string, string>)[k]);
            })
        ),
    ];

    const advanced = [
        selRow(t.settings.synthesisEngine, engine,
            (v) => { setSynthesisInnerEngine('structural', v); setEngine(v); },
            [['cg', t.settings.synthEngineCG], ['dls', t.settings.synthEngineDLS],
             ['newton', t.settings.synthEngineNewton], ['newton-cg', t.settings.synthEngineNewtonCG],
             ['sqp', t.settings.synthEngineSQP], ['trust-region', t.settings.synthEngineTrustRegion]]),
        numRow(ts.jitterPct,  (jitterPct * 100), v => onJitter(Math.max(0, v) / 100), ts.jitterHelp),
        numRow(ts.refineIter, refineIter, v => onRefineIter(Math.max(1, Math.round(v)))),
        numRow(ts.addMaxNm,   addMaxNm,   v => onAddMax(Math.max(2, v)), ts.addMaxHelp),
        numRow(ts.maxLayers,  maxLayers,  v => onMaxLayers(Math.max(1, Math.round(v)))),
        selRow(t.settings.threads, String(threads),
            (v) => { const n = parseInt(v, 10); setThreadCount(n); setThreads(n); },
            threadSelectOptions(t), t.settings.threadsHint),
        numRow(ts.deepMaxMin, deepMaxMin, v => onDeepMaxMin(Math.max(0, Math.round(v))), ts.deepMaxMinHelp),
        seedRow({ ts, seed, onSeed, running, c }),
    ];

    return h(SynthesisSidebarFrame, {
        sessionKey: 'structural-optimizer',
        c,
        poolProps: {
            catalogs, selectedCats, onToggleCat, onSelectAllCats, onClearCats,
            excludedMats, onToggleMat, running, c,
            labels: { materialPool: ts.materialPool, poolAll: ts.poolAll, poolClear: ts.poolClear },
            warnLabel: t.pool.warn,
        },
        settingsLabel: ts.settings, advancedLabel: ts.advanced,
        everyday, advanced,
    });
}

// ── History table ───────────────────────────────────────────────────────────────
const KIND_COLORS: Record<string, string> = { add: '#43a047', split: '#26a69a', remove: '#ef5350', merge: '#ab47bc', perturb: '#5c6bc0', seed: '#ffb300', baseline: '#78909c' };
// The seed each run block drew from, taken from its first row that records one.
function seedsByRun(generations: Row[]) {
    const seeds = new Map<number, number>();
    for (const g of generations) {
        if (g.runNum != null && g.seed != null && !seeds.has(g.runNum)) seeds.set(g.runNum, g.seed);
    }
    return seeds;
}

export function HistoryTable({ generations, bestMF, onRestore, showSide, c, t }: View & { generations: Row[]; bestMF: number; onRestore: (row: Row) => void; showSide: boolean }) {
    const ts = t.structural;
    const seeds = seedsByRun(generations);
    return h(History, {
        rows: generations, bestMF, onRestore, showSide, c,
        labels: {
            noGens: (ts as typeof ts & { noGens?: string }).noGens, genCol: ts.genCol, layersCol: ts.layersCol, mfCol: ts.mfCol, ...{ omfCol: ts.omfCol },
            totCol: ts.totCol, timeCol: ts.timeCol, dMFCol: ts.dMFCol, matCol: ts.matCol, restore: ts.restore,
            runSeparator: (n: number | null | undefined) => (n != null && seeds.has(n) ? ts.runSeparatorSeed(n, seeds.get(n)!) : ts.runSeparator(n)),
            sideCol: t.synthesisShell.sideCol, sideFront: t.synthesisShell.sideFront, sideBack: t.synthesisShell.sideBack,
        },
        typeColumn: {
            header: ts.opCol,
            render: (row: Row) => row.kind
                ? h('span', { style: {
                    padding: '1px 6px', borderRadius: 3, fontSize: 10, fontWeight: 600,
                    background: `${KIND_COLORS[row.kind] || c.border}22`, color: KIND_COLORS[row.kind] || c.text,
                } }, (ts.kindLabel as Record<string, string>)[row.kind] || row.kind)
                : '—',
        },
    });
}

// ── Top designs (Pareto) panel ──────────────────────────────────────────────────
export function TopDesignsPanel({ topDesigns, bestMF, onRestore, c, t }: View & { topDesigns: Row[]; bestMF: number; onRestore: (row: Row) => void }) {
    return h(TopPanel, {
        topDesigns, bestMF, onRestore, c, genPrefix: '#',
        labels: {
            topDesigns: t.structural.topDesigns, restore: t.structural.restore, runSeparator: t.structural.runSeparator,
            layers: t.synthesisShell.layers,
        },
    });
}
