/**
 * The window's one control row, the sample settings behind it, and the tabs
 * that pick which plot is drawn.
 *
 * On the row: which measurement is being characterized, and the button that
 * runs it. In the panel: everything that describes the sample and the model,
 * which is set once for a witness and then left alone.
 */

import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { PickerDropdown } from '../../../ui/PickerDropdown.js';
import {
    ActionButton, ChoiceGroup, FieldLabel, NumInput, SelectField,
} from '../../analysis/chrome/controls.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../../analysis/chrome/popover.js';
import { ControlRow } from '../../analysis/chrome/layout.js';
import { INDEX_MODELS } from '../../../../utils/materials/characterization/nkFit.js';
import { TabBtn } from '../chrome/panel.js';
import { selectedIndexModel, thicknessSettingNm } from './model.js';
import type { ComponentProps } from 'react';
import type { useNkCharacterization } from './useNkCharacterization.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
type Colors = ComponentProps<typeof ChoiceGroup>['c'] & ComponentProps<typeof SettingsMenu>['c'] & ComponentProps<typeof ControlRow>['c'];
type Words = typeof en.nkCharacterization;
type Curve = ReturnType<typeof import('./model.js').characterizableCurves>[number];
type State = ReturnType<typeof useNkCharacterization>;
type Props = { c: Colors; t: typeof en; nk: Words; state: State; notices: ComponentProps<typeof NoticeBadge>['notices'] };

const { createElement: h } = React;

const NONE = '';

function curveOptions(curves: Curve[], quantity: string, noneLabel: string) {
    return [
        { id: NONE, label: noneLabel },
        ...curves
            .filter(curve => curve.quantity === quantity)
            .map(curve => ({
                id: curve.id,
                label: `${curve.name} (${curve.aoi ?? 0}°)`,
            })),
    ];
}

/**
 * Curve names routinely contain the design and exported quantity, which is
 * wider than a docked toolbar. A native select on Windows lets that text paint
 * outside its box; PickerDropdown's closed trigger clips it reliably and keeps
 * the full name available in the list and tooltip.
 */
export function CurvePicker({ c, nk, curves, quantity, value, onChange, disabled, picker }: { c: Colors; nk: Words; curves: Curve[]; quantity: string; value: string; onChange: (value: string) => void; disabled?: boolean; picker?: Pick<ComponentProps<typeof PickerDropdown>, 'autoOpen' | 'bare' | 'onClose'> }) {
    const options = curveOptions(curves, quantity, nk.noCurve);
    const selected = options.find(option => option.id === value) || options[0];
    const search = (query: string) => {
        const needle = query.toLowerCase().trim();
        return options
            .filter(option => !needle || option.label.toLowerCase().includes(needle))
            .map(option => ({ ...option, title: option.label }));
    };
    return h('div', {
        style: {
            width: '100%', minWidth: 0,
            opacity: disabled ? 0.5 : 1,
            pointerEvents: disabled ? 'none' : 'auto',
        },
    }, h(PickerDropdown, {
        c, compact: true, value, onChange,
        triggerLabel: selected!.label,
        groups: [], search, sections: false,
        searchPlaceholder: nk.searchCurves,
        allLabel: '', emptyText: nk.noMatchingCurves,
        minDropWidth: 280,
        ...picker,
    }));
}

/** The lazily rendered body of the settings popover. Exported for UI tests. */
export function SampleSettingsContent({ c, t, nk, state }: Omit<Props, 'notices'>) {
    const { settings, setField, design } = state;
    const ellipsometry = state.measurementMode === 'ellipsometry';
    return h(React.Fragment, null,
        h(SettingRow, { c, label: nk.indexModel },
            h(SelectField, {
                c, width: 150, value: selectedIndexModel(settings)!,
                onChange: value => setField('indexModel', value),
                options: INDEX_MODELS.map(id => ({ id, label: (nk.models as Record<string, string>)[id] })),
            })),
        h(SettingRow, { c, label: nk.substrate },
            h('div', { style: { width: 150 } }, h(MaterialPicker, {
                c, t,
                value: settings.substrateId || design?.substrate?.material || 'BK7',
                onChange: value => setField('substrateId', value),
            }))),
        !ellipsometry && h(SettingRow, { c, label: nk.substrateThickness },
            h(NumInput, {
                c, width: 70, min: 0.01, max: 100, step: 0.1,
                value: Number(settings.substrateThicknessMm)
                    || (design?.substrate?.thickness ?? 1.0),
                onChange: value => setField('substrateThicknessMm', String(value)),
            }),
            h('span', { style: { color: c.textDim, marginLeft: 5 } }, t.units.mm)),
        ellipsometry && h(SettingRow, { c, label: nk.deltaConvention },
            h(SelectField, {
                c, width: 150, value: settings.deltaConvention || 'azzam',
                onChange: value => setField('deltaConvention', value),
                options: [
                    { id: 'azzam', label: nk.deltaAzzam },
                    { id: 'reversed', label: nk.deltaReversed },
                ],
            })),
        h(SettingRow, { c, label: nk.range },
            h(NumInput, {
                c, width: 68, positive: true, step: 10,
                value: Number(settings.lambdaStart) || 0,
                onChange: value => setField('lambdaStart', String(value)),
            }),
            h('span', { style: { color: c.textDim, margin: '0 5px' } }, '–'),
            h(NumInput, {
                c, width: 68, positive: true, step: 10,
                value: Number(settings.lambdaEnd) || 0,
                onChange: value => setField('lambdaEnd', String(value)),
            })),
        h(SettingRow, { c, label: nk.thickness, wrap: true },
            h(ChoiceGroup, {
                c, activeId: settings.fixThickness ? 'hold' : 'solve',
                onSelect: id => setField('fixThickness', id === 'hold'),
                items: [
                    { id: 'solve', label: nk.thicknessSolve, title: nk.thicknessSolveHint },
                    { id: 'hold', label: nk.thicknessHold, title: nk.thicknessHoldHint },
                ],
            }),
            h(NumInput, {
                c, width: 74, min: 0, max: 1e6, step: 10, title: nk.thicknessHint,
                value: thicknessSettingNm(design, settings),
                onChange: value => setField('thicknessNm', String(value)),
            }),
            h('span', { style: { color: c.textDim, marginLeft: 5 } }, t.units.nm)),
        // The field is read under Solve as well as under Hold, and the two
        // meanings are far apart: held exactly, or the centre of the thickness
        // search. Left unsaid, a value from the wrong film silently puts the
        // answer outside the searched range.
        h('div', { style: { color: c.textDim, fontSize: 10.5, lineHeight: 1.45, paddingLeft: 2 } },
            settings.fixThickness ? nk.thicknessHoldNote : nk.thicknessSolveNote),
    );
}

function SampleSettings({ c, t, nk, state }: Omit<Props, 'notices'>) {
    // No windowId: these settings describe one witness sample, not a way of
    // looking at a design, so there is nothing here worth saving as a default.
    return h(SettingsMenu, { c, t, label: t.analysisChrome.settings, width: 320 },
        h(SampleSettingsContent, { c, t, nk, state }));
}

/**
 * Which of the three plots is drawn.
 *
 * They are three views of one result rather than three settings, so they sit on
 * the plot they change instead of in the control row, where they read as
 * another switch beside the curve pickers and wrap away from the plot on a
 * narrow dock.
 */
export function ViewTabs({ c, nk, state }: Pick<Props, 'c' | 'nk' | 'state'>) {
    const { view, setViewField } = state;
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0,
            padding: '0 8px', borderBottom: `1px solid ${c.border}`,
        },
    }, [
        ['constants', nk.viewConstants],
        ['fit', nk.viewFit],
        ['residual', nk.viewResidual],
    ].map(([id, label]) => h(TabBtn, {
        key: id, c, active: view.view === id, onClick: () => setViewField('view', id!),
    }, label)));
}

/**
 * What the run is doing and for how long, beside the Stop button.
 *
 * The stage comes from the worker and the seconds from this thread, so the
 * line says that both are alive: a stage that stops changing with the clock
 * still running is a worker that has stalled, and a clock that stops is the
 * window itself.
 */
export function runStatus(nk: Words, progress: State['progress'], elapsedSeconds: number) {
    const stage = progress?.stage;
    const doing = stage === 'ranking'
        ? nk.progress.ranking(progress!.done, progress!.total)
        : ((nk.progress as Record<string, string | ((...args: number[]) => string)>)[stage!] || nk.running);
    return `${doing} · ${nk.elapsed(elapsedSeconds)}`;
}

export function CharacterizationControls({ c, t, nk, state, notices }: Props) {
    const { curves, settings, measurementMode, setField, running } = state;
    const noCurves = curves.length === 0;
    const ellipsometry = measurementMode === 'ellipsometry';
    const quantities = ellipsometry
        ? [['PSI', 'Ψ', settings.psiId, 'psiId'], ['DEL', 'Δ', settings.deltaId, 'deltaId']]
        : [['T', 'T', settings.transmittanceId, 'transmittanceId'],
            ['R', 'R', settings.reflectanceId, 'reflectanceId']];
    const ready = ellipsometry
        ? !!settings.psiId && !!settings.deltaId
        : state.chosen.length > 0;
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices }),
            h(SampleSettings, { key: 'settings', c, t, nk, state }),
        ],
    },
        h(ChoiceGroup, {
            c, activeId: measurementMode,
            onSelect: id => setField('measurementMode', id),
            items: [
                { id: 'photometry', label: nk.photometry },
                { id: 'ellipsometry', label: nk.ellipsometry },
            ],
        }),
        // Keep the measurement pair together. The rest of the toolbar may wrap
        // on a narrow dock, but splitting T and R across separate rows makes the
        // pair much harder to scan and leaves either selector looking orphaned.
        h('div', {
            style: {
                display: 'grid',
                gridTemplateColumns: 'auto minmax(0, 1fr) auto minmax(0, 1fr)',
                alignItems: 'center', gap: 6,
                flex: '1 1 360px', minWidth: 260, maxWidth: 410,
            },
        },
            ...(quantities as [string, string, string, 'psiId' | 'deltaId' | 'transmittanceId' | 'reflectanceId'][]).flatMap(([quantity, label, value, key]) => [
                h(FieldLabel, { key: `${key}-label`, c }, label),
                h(CurvePicker, {
                    key, c, nk, curves, quantity, disabled: noCurves,
                    value, onChange: next => setField(key, next),
                }),
            ]),
        ),
        h(ActionButton, {
            c,
            label: running ? nk.stop : nk.run,
            title: running ? nk.stopHint : nk.runHint,
            disabled: !running && !ready,
            onClick: running ? state.stop : state.run,
        }),
        running && h('span', {
            style: { color: c.textDim, fontSize: 11, whiteSpace: 'nowrap' },
        }, runStatus(nk, state.progress, state.elapsedSeconds)),
    );
}
