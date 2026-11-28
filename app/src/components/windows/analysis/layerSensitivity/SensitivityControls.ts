import { CheckField, ChoiceGroup, FieldLabel, NumInput } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { SettingDivider, SettingRow, SettingsMenu } from '../chrome/popover.js';
import type { ComponentProps, ReactNode } from 'react';

declare const React: typeof import('react');

type Colors = ComponentProps<typeof ChoiceGroup>['c'] & ComponentProps<typeof SettingsMenu>['c'] & ComponentProps<typeof ControlRow>['c'];
type Words = NonNullable<ComponentProps<typeof SettingsMenu>['t']> & {
    analysisChrome: { settings: string };
    units: { nm: string };
    layerSensitivity: { scaleNormalized: string; scaleNormalizedTip: string; scaleAbsolute: string; scaleAbsoluteTip: string; modeLabel: string; modeRelative: string; modeAbsolute: string; relLabel: string; absLabel: string; includeLocked: string };
};
type State = { scale: string; setScale: (value: string) => void; mode: string; setMode: (value: string) => void; relPct: number; setRelPct: (value: number | null) => void; absDeltaNm: number; setAbsDeltaNm: (value: number | null) => void; includeLocked: boolean; setIncludeLocked: (value: boolean) => void };
type Props = { c: Colors; t: Words; state: State; trailing?: ReactNode[] };

const { createElement: h } = React;

/** Which scale the ranking is read on; the perturbation it measures is a setting. */
export function SensitivityControls({ c, t, state, trailing = [] }: Props) {
    const ls = t.layerSensitivity;
    return h(ControlRow, {
        c,
        trailing: [...trailing, h(SensitivitySetup, { key: 'setup', c, t, state })],
    },
        h(ChoiceGroup, {
            ariaLabel: ls.scaleNormalized,
            activeId: state.scale, onSelect: state.setScale, c,
            items: [
                { id: 'normalized', label: ls.scaleNormalized, title: ls.scaleNormalizedTip },
                { id: 'absolute', label: ls.scaleAbsolute, title: ls.scaleAbsoluteTip },
            ],
        }),
    );
}

/**
 * The perturbation applied to every layer: either a fraction of its own
 * thickness or a fixed thickness. Both fields stay on the panel with the unused
 * one disabled, so switching between them does not resize it.
 */
function SensitivitySetup({ c, t, state }: Props) {
    const ls = t.layerSensitivity;
    const relative = state.mode === 'relative';
    return h(SettingsMenu, {
        c, t, windowId: 'layerSensitivity', label: t.analysisChrome.settings, width: 260,
    },
        h(SettingRow, { c, label: ls.modeLabel },
            h(ChoiceGroup, {
                ariaLabel: ls.modeLabel, activeId: state.mode, onSelect: state.setMode, c,
                items: [
                    { id: 'relative', label: ls.modeRelative },
                    { id: 'absolute', label: ls.modeAbsolute },
                ],
            }),
        ),
        h(SettingRow, { c, label: ls.relLabel },
            h(NumInput, {
                value: state.relPct, min: 0.01, max: 100, step: 0.1, c, width: 68,
                disabled: !relative, onChange: state.setRelPct,
            }),
            h(FieldLabel, { c }, '%'),
        ),
        h(SettingRow, { c, label: ls.absLabel },
            h(NumInput, {
                value: state.absDeltaNm, min: 0.001, max: 1000, step: 0.1, c, width: 68,
                disabled: relative, onChange: state.setAbsDeltaNm,
            }),
            h(FieldLabel, { c }, t.units.nm),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: '' },
            h(CheckField, {
                c, label: ls.includeLocked, checked: state.includeLocked,
                onChange: event => state.setIncludeLocked(event.target.checked),
            }),
        ),
    );
}
