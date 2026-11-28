/**
 * The window's control row and its settings panel.
 *
 * The row holds what defines the run and what is drawn: the side being
 * deposited, whether it goes on the part or on witness chips, the state of the
 * opposite surface, T or R, and the layer curves. The monitor's geometry,
 * the spectral range, the export step and the output format are settings:
 * they are set once per instrument, and on the row they wrapped a docked window
 * twice over and moved every control on each resize.
 */

import {
    ActionButton, CheckField, ChoiceGroup, NumInput, RangeField, ResponseChoice,
} from '../../analysis/chrome/controls.js';
import { ControlRow } from '../../analysis/chrome/layout.js';
import {
    NoticeBadge, SettingDivider, SettingRow, SettingsMenu,
} from '../../analysis/chrome/popover.js';
import { decimalMarkRow, decimalsRow, delimiterRow } from '../../analysis/chrome/textTableRows.js';
import type * as ReactTypes from 'react';
import type en from '../../../../constants/locales/en.js';
import type { useSetupState } from './useSetupState.js';
declare const React: typeof ReactTypes;
type Colors = Parameters<typeof delimiterRow>[0]['c'] & ReactTypes.ComponentProps<typeof NoticeBadge>['c'];
type Setup = ReturnType<typeof useSetupState>;
type Save = { saving: boolean; progress: { i: number; total: number } | null; statusMsg: { type: string; message: string } | null; handleSave: () => void };
type Common = { c: Colors; t: typeof en; sp: typeof en.processSim; setup: Setup };

const { createElement: h, Fragment } = React;

const SIDE_COLORS = { front: '#1e88e5', back: '#e53935' };
const FORMATS = ['res', 'csv', 'txt'];

function StatusMessage({ c, status }: { c: Colors; status: NonNullable<Save['statusMsg']> }) {
    const error = status.type === 'error';
    return h('div', {
        title: status.message,
        style: {
            fontSize: 11, height: 28, display: 'flex', alignItems: 'center',
            padding: '0 8px', borderRadius: 6,
            color: error ? c.error : c.success,
            backgroundColor: (error ? c.error : c.success) + (c.light ? '20' : '30'),
            maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        },
    }, status.message);
}

function ProcessSettings({ c, t, sp, setup }: Common) {
    return h(SettingsMenu, { c, t, label: t.analysisChrome.settings, width: 300 },
        h(SettingRow, { c, label: sp.polarization },
            h(ChoiceGroup, {
                ariaLabel: sp.polarization, activeId: setup.polarization, onSelect: setup.setPolarization as (id: string) => void, c,
                items: [{ id: 'avg', label: sp.polAvg }, { id: 's', label: 's' }, { id: 'p', label: 'p' }],
            }),
        ),
        h(SettingRow, { c, label: sp.aoi },
            h(NumInput, { c, width: 68, value: setup.aoi, min: 0, max: 89, step: 1, onChange: setup.setAoi as (value: number | null) => void }),
        ),
        h(SettingRow, { c, label: 'λ' },
            h(RangeField, {
                c, unit: t.units.nm, width: 60,
                from: { value: setup.lambdaStart, positive: true, step: 10, onChange: setup.setLambdaStart as (value: number | null) => void },
                to: { value: setup.lambdaEnd, positive: true, step: 10, onChange: setup.setLambdaEnd as (value: number | null) => void },
            }),
        ),
        h(SettingRow, { c, label: sp.step },
            h(NumInput, {
                c, width: 68, value: setup.lambdaStep, positive: true, step: 0.5,
                onChange: setup.setLambdaStep as (value: number | null) => void,
            }),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: sp.exportStep },
            h(NumInput, {
                c, width: 68, title: sp.exportStepHint,
                value: setup.exportStep, positive: true, step: 0.1,
                onChange: setup.setExportStep as (value: number | null) => void,
            }),
        ),
        h(OutputSettings, { c, t, sp, setup }),
    );
}

// What a save writes. A .res file has one layout, so the rows under the format
// show for CSV and text only.
function OutputSettings({ c, t, sp, setup }: Common) {
    const { output, setOutputOption } = setup;
    const sx = t.spectrumExchange;
    const choice = (key: 'format' | 'files' | 'header' | 'scale', label: string, items: Array<{ id: string; label: string; title?: string }>) => h(SettingRow, { c, label },
        h(ChoiceGroup, { ariaLabel: label, activeId: output[key], c, items, onSelect: (id: string) => setOutputOption(key, id as never) }),
    );
    const rowArgs = { c, t, output, setOption: setOutputOption } as unknown as Parameters<typeof delimiterRow>[0];
    const format = choice('format', sp.fileFormat, FORMATS.map(id => ({ id, label: `.${id}` })));
    if (output.format === 'res') return format;
    return h(Fragment, null,
        format,
        choice('files', sp.filesLabel, [
            { id: 'step', label: sp.filesPerStep },
            { id: 'table', label: sp.filesTable, title: sp.filesTableHint },
        ]),
        choice('header', sp.headerLabel, [
            { id: 'layers', label: sp.headerLayers, title: sp.headerLayersHint },
            { id: 'conditions', label: sp.headerConditions, title: sp.headerConditionsHint },
            { id: 'none', label: sp.headerNone, title: sp.headerNoneHint },
        ]),
        delimiterRow(rowArgs),
        choice('scale', sx.exportScaleLabel, [
            { id: 'percent', label: sx.percent },
            { id: 'fraction', label: sx.fraction },
        ]),
        decimalsRow(rowArgs),
        decimalMarkRow(rowArgs),
    );
}

function saveLabel(sp: typeof en.processSim, save: Save, ext: string) {
    if (!save.saving) return sp.saveBtn(ext);
    return save.progress ? sp.savingStep(save.progress.i, save.progress.total) : sp.saving;
}

export function ProcessControls({ c, t, sp, setup, deposition, save, notices, chipMode }: Common & { deposition: { N: number }; save: Save; notices: Array<{ label: string; tone?: string }>; chipMode: boolean }) {
    const hasActive = deposition.N > 0;
    const ext = `.${setup.output.format}`;
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            save.statusMsg && h(StatusMessage, { key: 'status', c, status: save.statusMsg }),
            h(ActionButton, {
                key: 'save', c, label: saveLabel(sp, save, ext),
                title: sp.saveBtn(ext), disabled: !hasActive || save.saving,
                onClick: save.handleSave, tour: 'save',
            }),
            h(ProcessSettings, { key: 'settings', c, t, sp, setup }),
        ],
    },
        h(ChoiceGroup, {
            label: sp.activeSide, activeId: setup.activeSide, onSelect: setup.setActiveSide as (id: string) => void, c,
            items: [
                { id: 'front', label: sp.front, color: SIDE_COLORS.front },
                { id: 'back', label: sp.back, color: SIDE_COLORS.back },
            ],
        }),
        h(ChoiceGroup, {
            label: sp.depositOn, activeId: setup.mode, onSelect: setup.setMode as (id: string) => void, c,
            items: [
                { id: 'part', label: sp.modePart },
                { id: 'chips', label: sp.modeChips },
            ],
        }),
        // A witness chip's back face is always bare; the opposite-side choice
        // belongs to the part alone.
        !chipMode && h(ChoiceGroup, {
            label: sp.secondSurface, activeId: setup.secondSurface, onSelect: setup.setSecondSurface as (id: string) => void, c,
            items: [
                { id: 'bare', label: sp.bare },
                { id: 'coated', label: sp.coated },
            ],
        }),
        // What the monitor reads: a photometer in the chamber measures T or R.
        h(ResponseChoice, { c, t, activeId: setup.quantity, onSelect: setup.setQuantity as (id: string) => void }),
        h(CheckField, {
            c, label: sp.showAllLayers, title: sp.showAllHint,
            checked: setup.showAll,
            onChange: (event: ReactTypes.ChangeEvent<HTMLInputElement>) => setup.setShowAll(event.target.checked),
        }),
    );
}
