import { qualifierValueText } from '../../../../utils/synthesis/qualifiers.js';
import { SplitPane } from '../../../docking/SplitPane.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { environmentLabel } from '../../design/environments/currentEnvironment.js';
import { ActionButton } from '../chrome/controls.js';
import { TrialPlot } from './TrialPlot.js';
import { chip, tableStyles } from './ui.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { Dispatch, SetStateAction } from 'react';
import type { CompletedMonteCarloView, MonteCarloTrial, RunResult } from './monteCarloTypes.js';
import type { buildTrialDetailRows } from './trialModel.js';
import type { DockNode, DockSplit } from '../../../docking/treeUtils.js';
declare const React: typeof import('react');
type Words = typeof en.errorAnalysis;
type Common = { c: Palette; ea: Words };
type Rows = ReturnType<typeof buildTrialDetailRows>;
type Inputs = Parameters<typeof TrialPlot>[0]['inputs'];
type SaveTrial = { saveTrial: () => void; saving: boolean; canSave: boolean; saveError: boolean };
type Props = Common & SaveTrial & {
    t: typeof en; trials: MonteCarloTrial[]; selected: number; setSelected: Dispatch<SetStateAction<number>>;
    trial: MonteCarloTrial | null; loaded: number | null; loadThicknesses: () => void; canLoad: boolean;
    rows: Rows; plotInputs: Inputs; split?: number[]; setSplit?: (sizes: number[]) => void;
    snapshot: RunResult['snapshot']; selectedView?: CompletedMonteCarloView;
};

const { createElement: h } = React;

// The environment a failing check of a trial fails in, on a design with
// environments, after its value; nothing without environments.
const failedIn = (result: { env?: { number: number; name: string | null } }) => (result.env ? ` (${environmentLabel(result.env as { name?: string }, result.env.number)})` : '');

function TrialList({ trials, selected, setSelected, c, ea }: Pick<Props, 'trials' | 'selected' | 'setSelected' | 'c' | 'ea'>) {
    return h('div', {
        style: { width: 150, flexShrink: 0, borderRight: `1px solid ${c.border}`, overflowY: 'auto', background: c.panel + '55' }
    }, trials.map((trial, i) => {
        const failed = trial.spec && trial.spec.allPass === false;
        const mark = !trial.spec ? '' : failed ? '✗' : '✓';
        const markColor = !trial.spec ? c.textDim : failed ? c.error : c.success;
        return h('div', {
            key: i, onClick: () => setSelected(i),
            style: {
                padding: '4px 10px', cursor: 'pointer', fontSize: 12,
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                background: i === selected ? (c.accent + '33') : 'transparent',
                borderLeft: `2px solid ${i === selected ? c.accent : 'transparent'}`,
            }
        },
            h('span', null, `${ea.trialN || 'Trial'} ${trial.i}`),
            h('span', { style: { color: markColor, fontWeight: 700 } }, mark),
        );
    }));
}

function TrialToolbar({
    trial, loaded, loadThicknesses, canLoad, c, ea, saveTrial, saving, canSave, saveError,
}: SaveTrial & Pick<Props, 'trial' | 'loaded' | 'loadThicknesses' | 'canLoad' | 'c' | 'ea'>) {
    if (!trial) return null;
    return h('div', {
        style: { padding: '6px 12px', borderBottom: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, flexWrap: 'wrap' }
    },
        h(ActionButton, {
            c, label: ea.saveTrial, title: canSave ? ea.saveTrialTip : ea.saveTrialNoFolder,
            disabled: saving || !canSave, onClick: saveTrial,
        }, tablerIcon('file-plus', 14)),
        h(ActionButton, {
            c, label: ea.loadTrial, title: canLoad ? ea.loadTrialTip : ea.trialLayersChanged,
            disabled: !canLoad, onClick: loadThicknesses,
        }, tablerIcon('arrow-bar-to-down', 14)),
        canLoad && loaded === trial.i && h('span', { style: { color: c.success, fontSize: 11 } }, ea.loadedOk),
        saveError && h('span', { role: 'alert', style: { color: c.error, fontSize: 11 } }, ea.saveTrialFailed),
    );
}

function TrialSpecBand({ trial, c, t, ea }: Pick<Props, 'trial' | 'c' | 't' | 'ea'>) {
    if (!trial || !trial.spec) return null;
    return h('div', {
        style: { padding: '6px 12px', borderBottom: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 0 }
    },
        chip(
            trial.spec.allPass
                ? (ea.specAllPassShort || 'Spec PASS')
                : `${trial.spec.total - trial.spec.passing}/${trial.spec.total} ${(t.specification && t.specification.failSuffix) || 'fail'}`,
            trial.spec.allPass ? c.success : c.error, null, 'v',
        ),
        ...(trial.spec.results || []).filter((result) => result.pass === false).map((result, i) =>
            chip(`✗ ${result.label} = ${qualifierValueText(result, t.units)}${failedIn(result)}`, '#ef5350', null, i)),
    );
}

function TrialLayerTable({ rows, hasIndexErrors, c, ea, units }: Common & { rows: Rows; hasIndexErrors: boolean; units: typeof en.units }) {
    const { th, td } = tableStyles(c);
    return h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse' } },
            h('thead', null, h('tr', null,
                h('th', { style: { ...th, textAlign: 'left' } }, ea.colLayer || 'Layer'),
                h('th', { style: { ...th, textAlign: 'left' } }, ea.colMaterial || 'Material'),
                h('th', { style: th }, ea.colNominalThickness || 'd₀ (nm)'),
                h('th', { style: th }, `Δd (${units.nm})`),
                h('th', { style: th }, ea.colNew || 'd (nm)'),
                hasIndexErrors && h('th', { style: th }, 'Δn'),
                hasIndexErrors && h('th', { style: th }, 'Δk'),
            )),
            h('tbody', { className: 'tf-copyable' }, rows.map((row, i) => {
                const newD = Math.max(0, row.nominal + row.dThk);
                const deltaColor = Math.abs(row.dThk) < 1e-9 ? c.textDim : (row.dThk > 0 ? '#4fc3f7' : '#ef9800');
                return h('tr', { key: i, style: { background: i % 2 ? c.panel + '44' : 'transparent' } },
                    h('td', { style: { ...td, textAlign: 'left', color: c.text } }, row.label),
                    h('td', { style: { ...td, textAlign: 'left', color: c.textDim } },
                        h('span', {
                            title: row.material || '',
                            style: { display: 'inline-block', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }
                        }, row.material || '—')),
                    h('td', { style: { ...td, color: c.textDim } }, row.nominal.toFixed(2)),
                    h('td', { style: { ...td, color: deltaColor, fontWeight: 600 } }, (row.dThk >= 0 ? '+' : '') + row.dThk.toFixed(3)),
                    h('td', { style: { ...td, color: c.text } }, newD.toFixed(2)),
                    hasIndexErrors && h('td', { style: { ...td, color: c.textDim } }, row.dn != null ? (row.dn >= 0 ? '+' : '') + row.dn.toFixed(4) : '—'),
                    hasIndexErrors && h('td', { style: { ...td, color: c.textDim } }, row.dk != null ? (row.dk >= 0 ? '+' : '') + row.dk.toFixed(4) : '—'),
                );
            })),
        ),
    );
}

const SPLIT_CHILDREN = [{ id: 'trial-layers' }, { id: 'trial-plot' }];

/**
 * The trial selected: its layers above its curve, split by a divider whose
 * position is `split` (percent of the height, [table, plot]). The curve is
 * computed with `plotInputs` (TrialPlot.js).
 */
export function TrialDetailsPanel(props: Props) {
    const {
        trials, selected, setSelected, trial, loaded, loadThicknesses, canLoad, rows, c, t, ea, plotInputs,
        snapshot, selectedView, saveTrial, saving, canSave, saveError, split = [45, 55], setSplit = () => {},
    } = props;
    const hasIndexErrors = rows.some((row) => row.dn != null || row.dk != null);
    return h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
        h(TrialList, { trials, selected, setSelected, c, ea }),
        h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
            h(TrialToolbar, { trial, loaded, loadThicknesses, canLoad, c, ea, saveTrial, saving, canSave, saveError }),
            h(TrialSpecBand, { trial, c, t, ea }),
            h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
                h(SplitPane, { c, onSizesChange: setSplit, node: { direction: 'v', sizes: split, children: SPLIT_CHILDREN as DockNode[] } as DockSplit, children: [
                    h(TrialLayerTable, { rows, hasIndexErrors, c, ea, units: t.units }),
                    h(TrialPlot, {
                        inputs: plotInputs, c, t,
                        selectedView, snapshot, record: trial,
                        name: trial ? `${ea.trialN} ${trial.i}` : '',
                        designName: plotInputs ? ea.chartTheoretical(String(plotInputs.options.char)) : '',
                        lambdaAxis: t.spectralAxis.lambdaShort,
                    }),
                ] }),
            ),
        ),
    );
}
