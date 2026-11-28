import { CheckField, ChoiceGroup, NumInput, SelectField } from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { isOpticalUnit, X_UNIT_IDS } from './xScale.js';
import { COMPONENT_IDS, Y_SCALE_IDS } from './yScale.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { useEFieldState } from './useEFieldState.js';
declare const React: typeof import('react');
type Props = { c: Palette; t: typeof en; ef: typeof en.eField; state: ReturnType<typeof useEFieldState>; notices: Parameters<typeof NoticeBadge>[0]['notices'] };
const { createElement: h } = React;

// Front and back carry the same colours here as everywhere else a side is
// chosen, so the two windows can be read side by side.
const SIDE_COLORS = { front: '#1e88e5', back: '#e53935' };

// Wide enough for the longest quantity, component and depth-unit name on one
// line. A dropdown narrower than its text wraps the closed box and spills out
// of it, so the names are kept short and this is sized to them.
const SELECT_WIDTH = 186;

/** Which field is plotted; the wavelength and angle it is computed at are settings. */
export function EFieldControls({ c, t, ef, state, notices }: Props) {
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(EFieldSetup, { key: 'setup', c, t, ef, state }),
        ],
    },
        h(ChoiceGroup, {
            label: ef.pol, activeId: state.pol, onSelect: state.setPol, c,
            items: [
                { id: 'avg', label: ef.polAvg },
                { id: 's', label: ef.polS },
                { id: 'p', label: ef.polP },
            ],
        }),
        h(ChoiceGroup, {
            label: ef.side, ariaLabel: ef.side,
            activeId: state.side, onSelect: state.setSide, c,
            items: [
                { id: 'front', label: ef.front, color: SIDE_COLORS.front, disabled: !state.sideOffered.front },
                { id: 'back', label: ef.back, color: SIDE_COLORS.back, disabled: !state.sideOffered.back },
            ],
        }),
    );
}

/**
 * The wavelength the depth axis measures optical distance at: the design's own
 * while the box is ticked, typed when it is not. It does not enter the field
 * calculation, only where the curve's depths land.
 */
function AxisReferenceRow({ c, ef, state }: Omit<Props, 't' | 'notices'>) {
    const optical = isOpticalUnit(state.display.xUnit);
    return h(SettingRow, { c, label: ef.axisRef },
        h(CheckField, {
            c, label: ef.axisRefFromDesign, title: ef.axisRefFromDesignTip,
            checked: state.axisRefFromDesign, disabled: !optical,
            onChange: event => state.setAxisRefFromDesign(event.target.checked),
        }),
        h(NumInput, {
            value: state.axisRefLambda, positive: true, step: 10, c, width: 72,
            disabled: !optical || state.axisRefFromDesign,
            onChange: state.setAxisRefLambda,
        }),
    );
}

function EFieldSetup({ c, t, ef, state }: Omit<Props, 'notices'>) {
    return h(SettingsMenu, {
        c, t, windowId: 'eFieldEvaluation', label: t.analysisChrome.settings,
    },
        h(SettingRow, { c, label: ef.wavelength },
            h(NumInput, {
                value: state.lambda, positive: true, step: 10, c, width: 72,
                onChange: state.setLambda,
            }),
        ),
        h(SettingRow, { c, label: ef.aoi },
            h(NumInput, {
                value: state.theta, min: 0, max: 89, step: 1, c, width: 72,
                onChange: state.setTheta,
            }),
        ),
        h(SettingRow, { c, label: ef.quantity },
            h(SelectField, {
                c, value: state.display.quantity, onChange: state.setQuantity, width: SELECT_WIDTH,
                options: Y_SCALE_IDS.map(id => ({ id, label: ef.quantities[id as keyof typeof ef.quantities] })),
            }),
        ),
        h(SettingRow, { c, label: ef.component },
            h(SelectField, {
                c, value: state.display.component, onChange: state.setComponent, width: SELECT_WIDTH,
                options: COMPONENT_IDS.map(id => ({ id, label: ef.components[id as keyof typeof ef.components] })),
            }),
        ),
        h(SettingRow, { c, label: ef.xAxis },
            h(SelectField, {
                c, value: state.display.xUnit, onChange: state.setXUnit, width: SELECT_WIDTH,
                options: X_UNIT_IDS.map(id => ({ id, label: ef.xUnits[id as keyof typeof ef.xUnits] })),
            }),
        ),
        // λ₀ is what the optical units are measured at, so it does nothing at
        // all on a physical depth axis. The row is disabled there rather than
        // removed, so the panel keeps its height.
        h(AxisReferenceRow, { c, ef, state }),
    );
}
