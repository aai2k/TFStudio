import { ChoiceGroup, NumInput } from '../chrome/controls.ts';
import { ControlRow } from '../chrome/layout.ts';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.ts';
import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { useThicknessState } from './useThicknessState.ts';

declare const React: typeof import('react');

type SetupProps = {
    c: Palette;
    t: Pick<typeof en, 'analysisChrome' | 'units'>;
    lt: (typeof en)['layerThicknesses'];
    state: ReturnType<typeof useThicknessState>;
};

const { createElement: h } = React;

const SIDE_COLORS = { front: '#1e88e5', back: '#e53935' };

/** The unit the bars read in and the coating they show; λ₀ is a setting. */
export function ThicknessControls({ c, t, lt, state, notices }: SetupProps & {
    notices: ComponentProps<typeof NoticeBadge>['notices'];
}) {
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(ThicknessSetup, { key: 'setup', c, t, lt, state }),
        ],
    },
        h(ChoiceGroup, {
            label: lt.units, activeId: state.units, onSelect: state.setUnits, c,
            items: [
                { id: 'nm',   label: t.units.nm, title: lt.unitNmTip },
                { id: 'OT',   label: 'OT', title: lt.unitOtTip },
                { id: 'QWOT', label: 'QW', title: lt.unitQwotTip },
                { id: 'FWOT', label: 'FW', title: lt.unitFwotTip },
            ],
        }),
        h(ChoiceGroup, {
            label: lt.side, ariaLabel: lt.side,
            activeId: state.side, onSelect: state.setSide, c,
            items: [
                { id: 'front', label: lt.front, color: SIDE_COLORS.front, disabled: !state.sideOffered.front },
                { id: 'back', label: lt.back, color: SIDE_COLORS.back, disabled: !state.sideOffered.back },
            ],
        }),
    );
}

function ThicknessSetup({ c, t, lt, state }: SetupProps) {
    return h(SettingsMenu, {
        c, t, windowId: 'layerThicknesses', label: t.analysisChrome.settings,
    },
        h(SettingRow, { c, label: lt.wavelength },
            h(NumInput, {
                value: state.lambda, positive: true, step: 10, c, width: 72,
                onChange: value => { if (value != null) state.setLambda(value); },
            }),
        ),
    );
}
