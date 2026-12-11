import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { ANALYSIS_DEFAULTS, registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession, useWindowSession } from '../../windowSession.js';
import { FieldLabel, NumInput, RangeField } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { formatChartReadout } from '../../../ui/chartOptions.js';

declare const React: typeof import('react');
const { createElement: h } = React;
type State = { lambdaStart: number; lambdaEnd: number; n0: number; ns: number; nL: number; nH: number;
    b: number; clusters: number; showTable: boolean; target: number | null };
const id = 'antireflectionLimit';
export const limitSession = createWindowSession<State>({
    ...sessionDefaults(id), target: null,
}, { id, savable: registryKeys(id) as (keyof State)[] });
export function useLimitSession() { return useWindowSession(limitSession, null); }

type Props = { c: Palette; t: typeof en; state: State; set: ReturnType<typeof useLimitSession>[1];
    floor?: number; extrapolated?: boolean };

function LimitSettings({ c, t, state, set }: Props) {
    const words = t.antireflectionLimit;
    const field = (key: 'n0' | 'ns' | 'nL' | 'nH' | 'b' | 'clusters', label: string) =>
        h(SettingRow, { c, label }, h(NumInput, { ...ANALYSIS_DEFAULTS[id].numbers[key],
            c, title: label, value: state[key],
            onChange: value => { if (value != null) set(key, value); } }));
    return h(SettingsMenu, { c, t, windowId: id, label: t.analysisChrome.settings },
        field('n0', words.incidentIndex), field('ns', words.substrateIndex),
        field('nL', words.lowIndex), field('nH', words.highIndex),
        field('b', words.calibration), field('clusters', words.clusters),
        h(SettingRow, { c, label: words.target }, h(NumInput, { c, title: words.target,
            value: state.target, nullable: true, min: 0, max: 100, step: 0.01,
            onChange: value => set('target', value) })),
        h('p', { style: { color: c.textDim, margin: '6px 0' } }, words.assumptions),
    );
}

export function LimitControls(props: Props) {
    const { c, t, state, set, floor, extrapolated } = props;
    const words = t.antireflectionLimit;
    return h(ControlRow, { c, trailing: [
        h(NoticeBadge, { c, key: 'notice', label: t.analysisChrome.notices,
            notices: [extrapolated && { label: words.extrapolated, detail: words.fitRange }] }),
        h(LimitSettings, { ...props, key: 'settings' }),
    ] },
        h(RangeField, { c, label: 'λ', unit: t.units.nm,
            from: { value: state.lambdaStart, positive: true, step: 1, title: t.settings.analysis.fields.lambdaStart,
                onChange: value => { if (value != null) set('lambdaStart', value); } },
            to: { value: state.lambdaEnd, positive: true, step: 1, title: t.settings.analysis.fields.lambdaEnd,
                onChange: value => { if (value != null) set('lambdaEnd', value); } },
        }),
        floor != null && h(FieldLabel, { c }, h('span', { title: words.floor }, 'R∞ = ' + formatChartReadout(floor) + '%')),
    );
}
