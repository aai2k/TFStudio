import { DIAGRAM_IDS, ILLUMINANTS, OBSERVERS } from '../../../../utils/physics/colorimetry.js';
import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
// The illuminant designations are standard names; only their descriptions are translated.
import { describedLabel } from '../../../../utils/physics/spectralWeightings.js';
import { TabBtn } from '../../../ui/tabBtn.js';
import {
    CheckField, ChoiceGroup, FieldLabel, NumInput, RangeField, ResponseChoice, SelectField, ToggleButton, pencilIcon,
} from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { NoticeBadge, SettingDivider, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { AoiChips } from '../opticalEvaluation/AoiChips.js';
import { ANGLE_CAP } from './angles.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { ReactNode } from 'react';
import type { ColorState } from './ColorEvaluation.js';
import type { useColorTargetEditor } from './useColorTargetEditor.js';
declare const React: typeof import('react');
type Words = typeof en.colorEval;
type Common = { c: Palette; ce: Words; state: ColorState };
type Notice = { label: ReactNode; detail?: ReactNode; tone?: string; action?: { label: ReactNode; onClick: () => void } };

const { createElement: h } = React;
const EXPOSURES = ANALYSIS_DEFAULTS.colorEvaluation.enums.exposure;
const ANGLE_MODES = ANALYSIS_DEFAULTS.colorEvaluation.enums.angleMode;

/**
 * Which spectrum the colour is computed from, together with the controls used
 * constantly while judging the colour. Observer, illuminant, sampling, how the
 * colour patches are shown and what the diagram draws besides the colour stay
 * in Settings. The angles are a list, as Optical Evaluation's angle chips, or a
 * range in equal steps. Targets draws the merit function's colour rows on the
 * diagram, as Optical Evaluation's draws its targets on the plot; `hasTargets`
 * is whether the diagram shown has any. Edit puts them into editing on the
 * diagram (`editor`, useColorTargetEditor.js).
 */
export function ColorControls({ c, t, ce, state, notices, hasTargets, editor }: Common & { t: typeof en; notices: Notice[]; hasTargets: boolean; editor: ReturnType<typeof useColorTargetEditor> }) {
    return h(ControlRow, {
        c,
        trailing: [
            h(TargetsButton, { key: 'targets', c, ce, state, hasTargets, editMode: editor.editMode }),
            h(ToggleButton, {
                key: 'edit', c, label: ce.editTargets, active: editor.editMode,
                onClick: () => editor.setEditMode(current => !current),
                title: editor.editMode ? ce.editTargetsTooltipOn : ce.editTargetsTooltipOff,
            }, pencilIcon()),
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(ColorSetup, { key: 'setup', c, t, ce, state }),
        ],
    },
        h(ResponseChoice, { c, t, activeId: state.characteristic, onSelect: state.setCharacteristic }),
        h(ChoiceGroup, {
            label: ce.pol, ariaLabel: ce.pol,
            activeId: state.pol, onSelect: state.setPol, c,
            items: [
                { id: 'avg', label: ce.polAvg },
                { id: 's', label: 's' },
                { id: 'p', label: 'p' },
            ],
        }),
        h(ToolbarField, { c, label: ce.aoi },
            h(ChoiceGroup, {
                ariaLabel: ce.aoi, activeId: state.angleMode, onSelect: state.setAngleMode, c,
                items: ANGLE_MODES.options.map(id => ({ id, label: ce.angleModes[id as keyof typeof ce.angleModes] })),
            }),
            state.angleMode === 'range'
                ? h(AngleRange, { c, ce, state })
                : h(AoiChips, { values: state.thetas, onChange: state.setThetas, c, oe: t.opticalEval, max: ANGLE_CAP }),
        ),
    );
}

// Editing shows the targets whatever the switch says, so the switch is parked
// on while it lasts.
function TargetsButton({ c, ce, state, hasTargets, editMode }: Common & { hasTargets: boolean; editMode: boolean }) {
    const active = (state.showTargets || editMode) && hasTargets;
    return h(ToggleButton, {
        c, label: ce.targets, active, disabled: !hasTargets || editMode,
        onClick: () => state.setDisplay('showTargets', !state.showTargets),
        title: hasTargets ? ce.targetsTip : ce.noTargetsTip,
    }, h('span', { style: { width: 14, height: 0, borderTop: `2px dotted ${active ? c.accent : c.textDim}` } }));
}

// A range of angles, degrees: the first, the last and the step between them.
function AngleRange({ c, ce, state }: Common) {
    const { angleStart, angleEnd, angleStep } = ANALYSIS_DEFAULTS.colorEvaluation.numbers;
    const field = (spec: { min: number; max: number; step: number }, value: number, onChange: (value: number) => void) => ({ value, min: spec.min, max: spec.max, step: spec.step, onChange: (next: number | null) => onChange(next as number) });
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 } },
        h(RangeField, {
            c, width: 48,
            from: field(angleStart, state.angleStart, state.setAngleStart),
            to: field(angleEnd, state.angleEnd, state.setAngleEnd),
        }),
        h(FieldLabel, { c }, ce.angleStep),
        h(NumInput, { ...field(angleStep, state.angleStep, state.setAngleStep), c, width: 44 }),
    );
}

/**
 * Which diagram the colour is drawn on, as tabs over the plot. The diagrams
 * are views of one result rather than settings, so they sit on the plot they
 * change instead of wrapping off the control row on a narrow dock.
 */
export function DiagramTabs({ c, ce, state }: Common) {
    return h('div', {
        style: {
            display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0, flexWrap: 'wrap',
            padding: '0 8px', borderBottom: `1px solid ${c.border}`,
        },
    },
        DIAGRAM_IDS.map(id => h(TabBtn, {
            key: id, c, active: state.diagram === id, title: ce.diagramTitles[id as keyof typeof ce.diagramTitles],
            onClick: () => state.setDiagram(id),
        }, ce.diagrams[id as keyof typeof ce.diagrams])),
    );
}

// Shrinks to the row when its angle chips would run past it, so the chips wrap
// onto more lines and + stays in reach. The label and the List or Range switch
// keep their width.
function ToolbarField({ c, label, children }: { c: Palette; label: string; children?: ReactNode }) {
    return h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 1 },
    }, h(FieldLabel, { c }, label), children);
}

// What the diagram draws besides the colour, each switched on its own.
const DISPLAY_KEYS = ['showWavelengths', 'showWhite', 'showPlanckian', 'showSrgb'] as const;

function ColorSetup({ c, t, ce, state }: Common & { t: typeof en }) {
    return h(SettingsMenu, {
        c, t, windowId: 'colorEvaluation', label: t.analysisChrome.settings, width: 320,
    },
        h(SettingRow, { c, label: ce.observer },
            h(SelectField, {
                value: state.observer, onChange: state.setObserver, c, width: 160,
                options: OBSERVERS,
            }),
        ),
        h(SettingRow, { c, label: ce.illuminant },
            h(SelectField, {
                value: state.illuminant, onChange: state.setIllum, c, width: 160,
                options: ILLUMINANTS.map(entry => ({ id: entry.id, label: describedLabel(entry, t.illuminants) })),
            }),
        ),
        h(SettingRow, { c, label: ce.step },
            h(NumInput, {
                value: state.step, positive: true, step: 1, c, width: 60,
                onChange: value => state.setStep(value as number),
            }),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: ce.exposure },
            h(SelectField, {
                value: state.exposure, onChange: state.setExposure, c, width: 160,
                options: EXPOSURES.options.map(id => ({ id, label: ce.exposures[id as keyof typeof ce.exposures] })),
            }),
        ),
        h(SettingRow, { c, label: ce.show },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                DISPLAY_KEYS.map(key => h(CheckField, {
                    key, c, label: ce.display[key], checked: state[key],
                    onChange: event => state.setDisplay(key, event.target.checked),
                })),
            ),
        ),
        h(SettingDivider, { c }),
        h('div', { style: { color: c.textDim, fontSize: 10, lineHeight: 1.5, padding: '6px 0 2px' } },
            ce.refNote),
    );
}
