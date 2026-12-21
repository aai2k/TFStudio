import { CheckField, ChoiceGroup, NumInput, SelectField } from '../chrome/controls.js';
import { SideChoice } from '../chrome/sideChoice.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { isOpticalUnit, X_UNIT_IDS } from './xScale.js';
import { COMPONENT_IDS, Y_SCALE_IDS } from './yScale.js';

import type { Palette } from '../../../../constants/colorPalettes.ts';
import type en from '../../../../constants/locales/en.js';
import type { useEFieldState } from './useEFieldState.js';
declare const React: typeof import('react');
type State = ReturnType<typeof useEFieldState>;
type Props = { c: Palette; t: typeof en; ef: typeof en.eField; state: State; notices: Parameters<typeof NoticeBadge>[0]['notices'] };
type FieldSettingsProps = { c: Palette; ef: typeof en.eField; state: Pick<State,
    'lambda' | 'theta' | 'display' | 'axisRefFromDesign' | 'axisRefLambda' | 'setLambda' | 'setTheta'
    | 'setQuantity' | 'setComponent' | 'setXUnit' | 'setAxisRefFromDesign' | 'setAxisRefLambda'> };
const { createElement: h } = React;

// Wide enough for the longest quantity, component and depth-unit name on one
// line. A dropdown narrower than its text wraps the closed box and spills out
// of it, so the names are kept short and this is sized to them.
const SELECT_WIDTH = 186;

type FieldChoicesProps = Pick<Props, 'ef' | 'c'> & {
    state: Pick<State, 'pol' | 'setPol' | 'side' | 'sideOffered' | 'setSide'>;
};

export function FieldChoices({ c, ef, state }: FieldChoicesProps) {
    return h(React.Fragment, null,
        h(ChoiceGroup, {
            label: ef.pol, activeId: state.pol, onSelect: state.setPol, c,
            items: [
                { id: 'avg', label: ef.polAvg },
                { id: 's', label: ef.polS },
                { id: 'p', label: ef.polP },
            ],
        }),
        h(SideChoice, {
            c, labels: ef, activeId: state.side, offered: state.sideOffered, onSelect: state.setSide,
        }),
    );
}

type ValueProps = Pick<Props, 'ef' | 'c'> & {
    state: Pick<State, 'theta' | 'setTheta' | 'setComponent' | 'setQuantity'> & {
        display: Pick<State['display'], 'quantity' | 'component'>;
    };
};

export function FieldValueRows({ c, ef, state }: ValueProps) {
    return h(React.Fragment, null,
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
    );
}

/** Which field is plotted; the wavelength and angle it is computed at are settings. */
export function EFieldControls({ c, t, ef, state, notices }: Props) {
    return h(ControlRow, {
        c,
        trailing: [
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(EFieldSetup, { key: 'setup', c, t, ef, state }),
        ],
    },
        h(FieldChoices, { c, ef, state }),
    );
}

/**
 * The wavelength the depth axis measures optical distance at: the design's own
 * while the box is ticked, typed when it is not. It does not enter the field
 * calculation, only where the curve's depths land.
 */
function AxisReferenceRow({ c, ef, state }: FieldSettingsProps) {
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
    }, h(FieldSettingRows, { c, ef, state }));
}

/** The field profile's incident conditions, quantity, component and depth scale. */
export function FieldSettingRows({ c, ef, state }: FieldSettingsProps) {
    return h(React.Fragment, null,
        h(SettingRow, { c, label: ef.wavelength },
            h(NumInput, {
                value: state.lambda, positive: true, step: 10, c, width: 72,
                onChange: state.setLambda,
            }),
        ),
        h(FieldValueRows, { c, ef, state }),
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
