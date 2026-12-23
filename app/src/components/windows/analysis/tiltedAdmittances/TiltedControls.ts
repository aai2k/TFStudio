import type { Palette } from '../../../../constants/colorPalettes.js';
import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import type en from '../../../../constants/locales/en.js';
import { MaterialPicker } from '../../../ui/MaterialPicker.js';
import { CheckField, ChoiceGroup, NumInput, RangeField } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { MaterialBandSetting } from '../chrome/materialBands.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.js';
import type { ComponentProps } from 'react';
import type { Session } from './sessionState.js';

declare const React: typeof import('react');
const { createElement: h } = React;

type Props = {
    c: Palette; t: typeof en; state: Session;
    set: <K extends keyof Session>(key: K, value: Session[K]) => void;
    notices: ComponentProps<typeof NoticeBadge>['notices'];
};

export function TiltedControls({ c, t, state, set, notices }: Props) {
    const text = t.tiltedAdmittances;
    const numberField = (key: 'start' | 'end' | 'step' | 'angle') => ({
        c, value: state[key], onChange: (value: number | null) => { if (value !== null) set(key, value); },
    });
    const picker = (key: 'material' | 'comparison' | 'incidentMedium') =>
        h('div', { style: { width: 150 } }, h(MaterialPicker, {
            c, t, value: state[key], onChange: id => set(key, id),
        }));

    return h(ControlRow, {
        c, trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(SettingsMenu, { key: 'settings', c, t, windowId: 'tiltedAdmittances', label: t.analysisChrome.settings, width: 300 },
                h(SettingRow, { c, label: t.designEditor.incidentMedium }, picker('incidentMedium')),
                h(SettingRow, { c, label: t.admittance.aoi }, h(NumInput, {
                    ...numberField('angle'), min: 0, max: ANALYSIS_DEFAULTS.tiltedAdmittances.numbers.angle.max, step: 1,
                })),
                h(SettingRow, { c, label: 'λ' }, h(RangeField, {
                    c, unit: t.units.nm, from: { ...numberField('start'), positive: true, step: 10 },
                    to: { ...numberField('end'), positive: true, step: 10 },
                })),
                h(SettingRow, { c, label: 'Δλ' }, h(NumInput, { ...numberField('step'), positive: true, step: 1 }), t.units.nm),
                h(SettingRow, { c, label: text.normalization }, h(ChoiceGroup, {
                    c, ariaLabel: text.normalization, activeId: state.normalization,
                    onSelect: id => set('normalization', id as Session['normalization']),
                    items: [
                        { id: 'ordinary', label: text.normalizations.ordinary, title: text.ordinaryTip },
                        { id: 'modified', label: text.normalizations.modified, title: text.modifiedTip },
                    ],
                })),
                h(MaterialBandSetting, { c, t, checked: state.showMaterialBands, onChange: value => set('showMaterialBands', value) }),
            ),
        ],
    },
        picker('material'),
        h(CheckField, { c, label: text.compare, checked: state.compare, onChange: e => set('compare', e.target.checked) }),
        state.compare && picker('comparison'),
        h(ChoiceGroup, {
            c, ariaLabel: text.component, activeId: state.component,
            onSelect: id => set('component', id as Session['component']),
            items: [{ id: 're', label: text.components.re }, { id: 'im', label: text.components.im }],
        }),
    );
}
