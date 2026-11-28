import { ChoiceGroup, NumInput } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.js';
import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { useProfilerState } from './useProfilerState.js';

declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en; rp: typeof en.riProfile; state: ReturnType<typeof useProfilerState> };

const { createElement: h } = React;

const SIDE_COLORS = { front: '#1e88e5', back: '#e53935', total: '#ab47bc' };

/** Which profile is plotted; the wavelength it is sampled at is a setting. */
export function ProfilerControls({ c, t, rp, state, notices }: Props & { notices: ComponentProps<typeof NoticeBadge>['notices'] }) {
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(ProfilerSetup, { key: 'setup', c, t, rp, state }),
        ],
    },
        h(ChoiceGroup, {
            label: rp.quantity, activeId: state.quantity, onSelect: state.setQuantity, c,
            items: (['n', 'k', 'both'] as const).map(id => ({ id, label: rp.quantities[id] })),
        }),
        h(ChoiceGroup, {
            label: rp.side, ariaLabel: rp.side,
            activeId: state.side, onSelect: state.setSide, c,
            items: [
                { id: 'front', label: rp.front, color: SIDE_COLORS.front, disabled: !state.sideOffered.front },
                { id: 'back', label: rp.back, color: SIDE_COLORS.back, disabled: !state.sideOffered.back },
                { id: 'total', label: rp.total, color: SIDE_COLORS.total, disabled: !state.sideOffered.total },
            ],
        }),
    );
}

function ProfilerSetup({ c, t, rp, state }: Props) {
    return h(SettingsMenu, {
        c, t, windowId: 'refractiveIndexProfiler', label: t.analysisChrome.settings,
    },
        h(SettingRow, { c, label: rp.wavelength },
            h(NumInput, {
                value: state.lambda, positive: true, step: 10, c, width: 72,
                onChange: state.setLambda,
            }),
        ),
    );
}
