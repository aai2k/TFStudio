import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { ActionButton, ChoiceGroup, FieldLabel, NumInput, ResponseChoice } from '../../analysis/chrome/controls.js';
import { ControlRow } from '../../analysis/chrome/layout.js';
import { SettingDivider, SettingRow, SettingsMenu } from '../../analysis/chrome/popover.js';
import { decimalMarkRow, decimalsRow, delimiterRow } from '../../analysis/chrome/textTableRows.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';

import type { ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { useMonitorWorksheet } from './useMonitorWorksheet.js';
import type { useWorksheetExport } from './useWorksheetExport.js';
declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en; state: ReturnType<typeof useMonitorWorksheet>; exportOutput: ReturnType<typeof useWorksheetExport>; trailing?: ReactNode[] };
const { createElement: h } = React;

export function WorksheetControls({ c, t, state, exportOutput, trailing = [] }: Props) {
    const mw = t.monitorWorksheet;
    const { session } = state;
    const sp = t.processSim;
    const sideChoice = h(ChoiceGroup, {
        c, ariaLabel: sp.activeSide, activeId: state.stepCount ? state.side : '',
        items: [
            { id: 'front', label: sp.front, disabled: !state.sideOffered.front },
            { id: 'back', label: sp.back, disabled: !state.sideOffered.back },
        ],
        onSelect: side => state.setField('side', side === 'back' ? 'back' : 'front'),
    });
    if (!state.stepCount) return h(ControlRow, { c }, sideChoice);

    return h(ControlRow, {
        c,
        trailing: [...trailing, h(MonitorSetup, { key: 'setup', c, t, state, exportOutput })],
    },
        sideChoice,
        h(FieldLabel, { c }, mw.layersPerChip),
        h(NumInput, {
            // A coater property, not a design one: the saved value must
            // survive a short design without being clamped down to it. More
            // layers than the run deposits simply puts the whole run on one
            // chip, which the planner handles as direct monitoring.
            value: session.layersPerChip, min: 1,
            max: ANALYSIS_DEFAULTS.monitorWorksheet.numbers.layersPerChip.max,
            step: 1, c, width: 56, tour: 'layers-per-chip',
            title: mw.layersPerChipTip, onChange: value => state.setLayersPerChip(value!),
        }),
        h(ActionButton, {
            label: mw.autoLambda, c, title: mw.autoLambdaTip, tour: 'auto-lambda',
            onClick: state.autoLambda,
        }),
        h(FieldLabel, { c }, mw.bulkLambda),
        h(NumInput, {
            value: state.bulkLambda, positive: true, step: 10, c, width: 72,
            title: mw.setAllLambdaTip, onChange: state.setBulkLambda,
        }),
        h(ActionButton, {
            label: mw.setAllLambda, c, title: mw.setAllLambdaTip,
            onClick: state.applyLambdaToAll,
        }),
        h(ActionButton, {
            label: mw.resetPlan, c, title: mw.resetPlanTip,
            disabled: !state.planned, onClick: state.resetPlan,
        }),
    );
}

// How the export writes its files: one for the run or one per chip, the
// header, and the numbers, as in the Process Exporter.
function exportRows({ c, t, exportOutput }: Pick<Props, 'c' | 't' | 'exportOutput'>) {
    if (!exportOutput) return [];
    const mw = t.monitorWorksheet;
    const sp = t.processSim;
    const { output, setOutputOption } = exportOutput;
    const choice = (key: 'files' | 'header', label: string, items: { id: string; label: string; title?: string }[]) => h(SettingRow, { c, label },
        h(ChoiceGroup, { ariaLabel: label, activeId: output[key], c, items, onSelect: id => setOutputOption(key, id) }),
    );
    const rowArgs = { c, t: t as unknown as Parameters<typeof delimiterRow>[0]['t'], output, setOption: setOutputOption };
    return [
        h(SettingDivider, { c }),
        choice('files', sp.filesLabel, [
            { id: 'table', label: sp.filesTable },
            { id: 'chip', label: mw.filesPerChip },
        ]),
        choice('header', sp.headerLabel, [
            { id: 'conditions', label: sp.headerConditions, title: mw.headerConditionsTip },
            { id: 'names', label: mw.headerNames },
            { id: 'none', label: sp.headerNone, title: sp.headerNoneHint },
        ]),
        delimiterRow(rowArgs),
        decimalsRow(rowArgs),
        decimalMarkRow(rowArgs),
    ];
}

function MonitorSetup({ c, t, state, exportOutput }: Omit<Props, 'trailing'>) {
    const mw = t.monitorWorksheet;
    const { session, setField } = state;
    return h(SettingsMenu, {
        c, t, windowId: 'monitorWorksheet', label: t.analysisChrome.settings, width: 300,
    },
        h(SettingRow, { c, label: mw.measured },
            h(ResponseChoice, { c, t, activeId: session.char, onSelect: value => setField('char', value) }),
        ),
        h(SettingRow, { c, label: mw.polarization },
            h(ChoiceGroup, {
                ariaLabel: mw.polarization, activeId: session.polarization, c,
                onSelect: value => setField('polarization', value),
                items: [
                    { id: 'avg', label: t.settings.analysis.fields.avg },
                    { id: 's', label: 's' },
                    { id: 'p', label: 'p' },
                ],
            }),
        ),
        h(SettingRow, { c, label: mw.aoi },
            h(NumInput, {
                value: session.theta, min: 0, max: 89, step: 1, c, width: 68,
                onChange: value => setField('theta', value!),
            }),
            h(FieldLabel, { c }, '°'),
        ),
        // The witness chip's glass. It follows the design substrate until
        // another material is picked; the reset appears only while overridden.
        h(SettingRow, { c, label: mw.chipGlass },
            h('div', { style: { width: 150 }, title: mw.chipGlassTip },
                h(MaterialPicker, {
                    value: session.chipMaterial || state.design?.substrate?.material || 'builtin:BK7',
                    onChange: value => setField('chipMaterial', value),
                    c, t, compact: true,
                }),
            ),
            session.chipMaterial ? h(ActionButton, {
                label: mw.chipGlassReset, c, title: mw.chipGlassResetTip,
                onClick: () => setField('chipMaterial', null),
            }) : null,
        ),
        h(SettingRow, { c, label: mw.witnessRatio },
            h(NumInput, {
                value: session.witnessRatio, min: 0.05, max: 10, step: 0.01, c, width: 68,
                title: mw.witnessRatioTip, onChange: value => setField('witnessRatio', value!),
            }),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: mw.layersInView },
            h(NumInput, {
                value: session.layersInView, min: 2, max: 200, step: 1, c, width: 68,
                title: mw.layersInViewTip, onChange: value => setField('layersInView', value!),
            }),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: mw.signalError },
            h(NumInput, {
                value: session.signalErrorPct, min: 0.001, max: 50, step: 0.1, c, width: 68,
                title: mw.signalErrorTip, onChange: value => setField('signalErrorPct', value!),
            }),
            h(FieldLabel, { c }, '%'),
        ),
        h(SettingRow, { c, label: mw.absSignalError },
            h(NumInput, {
                value: session.absSignalErrorPct, min: 0, max: 10, step: 0.05, c, width: 68,
                title: mw.absSignalErrorTip, onChange: value => setField('absSignalErrorPct', value!),
            }),
            h(FieldLabel, { c }, '%'),
        ),
        h(SettingRow, { c, label: mw.maxTermination },
            h(NumInput, {
                value: session.maxTerminationErrPct, min: 0.01, max: 100, step: 0.1, c, width: 68,
                title: mw.maxTerminationTip, onChange: value => setField('maxTerminationErrPct', value!),
            }),
            h(FieldLabel, { c }, '%'),
        ),
        ...exportRows({ c, t, exportOutput }),
    );
}
