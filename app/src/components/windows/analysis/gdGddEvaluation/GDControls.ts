import {
    CheckField, ChoiceGroup, NumInput, RangeField, ResponseChoice, ToggleButton, pencilIcon,
} from '../chrome/controls.js';
import { ControlRow } from '../chrome/layout.js';
import { MaterialBandSetting } from '../chrome/materialBands.js';
import { NoticeBadge, SettingDivider, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { gdGddTargetColor } from './gdTargets.js';
import { joinModelNotes } from '../../../../utils/physics/phaseDispersion/modelNotes.ts';
import { modelEntryText } from '../../../../utils/materials/materialModelText.js';
import type { ComponentProps } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import type { autoYRange } from './viewModel.js';
import type { RawSpectrum, useGDGDDState } from './useGDGDDState.js';
import type { useGdGddTargetEditor } from './useGdGddTargetEditor.js';

declare const React: typeof import('react');
type State = ReturnType<typeof useGDGDDState>;
type Editor = ReturnType<typeof useGdGddTargetEditor>;
type Text = typeof en.gdgdd;
type SetupProps = { c: Palette; t: typeof en; text: Text; state: State; raw: RawSpectrum | null; autoRange: ReturnType<typeof autoYRange> };
type DelaySettingsProps = Omit<SetupProps, 'raw' | 'state'> & {
    state: Pick<State, 'theta' | 'setTheta' | 'lamStart' | 'setLamStart' | 'lamEnd' | 'setLamEnd'
        | 'yMin' | 'setYMin' | 'yMax' | 'setYMax' | 'yAuto' | 'setYAuto' | 'showRef' | 'setShowRef' | 'refLam' | 'setRefLam'>;
};

const { createElement: h } = React;

// A disabled Edit button says why in its tooltip, so a phase plot, a CDC plot
// or the unscored side is not read as the feature being missing.
function editTitle(text: Text, editor: Editor) {
    if (editor.editBlocker === 'phase') return text.editPhaseTip;
    if (editor.editBlocker === 'cdc') return text.editCdcTip;
    if (editor.editBlocker === 'side') return text.editSideTip(text[editor.meritSide as 'front' | 'back']);
    return editor.editMode ? text.editTargetsTooltipOn : text.editTargetsTooltipOff;
}

function EditTargetsButton({ c, text, editor }: { c: Palette; text: Text; editor: Editor }) {
    return h(ToggleButton, {
        c, label: text.editTargets, active: editor.editMode, disabled: !!editor.editBlocker,
        onClick: () => editor.setEditMode((current: boolean) => !current),
        title: editTitle(text, editor),
    }, pencilIcon());
}

/**
 * The switches that decide which curve is drawn. Everything that describes the
 * range or the geometry it is drawn over lives in the Setup panel.
 */
export function GDControls({ c, t, text, state, raw, autoRange, notices, editor }: SetupProps & { notices: ComponentProps<typeof NoticeBadge>['notices']; editor: Editor }) {
    const hasTargets = state.targets.length > 0;
    const targetColor = gdGddTargetColor(state.target);
    // Editing shows the targets whatever the switch says, so the switch is
    // parked on while it lasts.
    const showing = (state.showTargets || editor.editMode) && hasTargets;
    return h(ControlRow, {
        c,
        ...{ 'data-gd-toolbar': 'curves' },
        trailing: [
            h(ToggleButton, {
                key: 'targets',
                c, label: text.targets || 'Targets',
                active: showing,
                disabled: !hasTargets || editor.editMode,
                onClick: () => state.setShowTargets(current => !current),
                title: hasTargets
                    ? (text.targetsTip || 'Show merit-function targets for this curve')
                    : (text.noTargetsTip || 'No matching merit-function targets'),
            },
                h('span', {
                    style: {
                        width: 14, height: 0,
                        borderTop: `2px dotted ${hasTargets ? targetColor : c.textDim}`,
                    },
                }),
            ),
            h(EditTargetsButton, { key: 'edit', c, text, editor }),
            h(NoticeBadge, { key: 'notices', c, notices, label: t.analysisChrome.notices }),
            h(GDSetup, { key: 'setup', c, t, text, state, raw, autoRange }),
        ],
    },
        h(DelayQuantity, { c, text, quantity: state.quantity, onSelect: state.setQuantity }),
        h(ResponseChoice, { c, t, activeId: state.target, onSelect: state.setTarget }),
        h(ChoiceGroup, {
            label: text.pol, activeId: state.pol, onSelect: state.setPol, c,
            items: [
                { id: 'avg', label: text.avg || 'avg' },
                { id: 's', label: 's' },
                { id: 'p', label: 'p' },
            ],
        }),
        h(ChoiceGroup, {
            label: text.side, ariaLabel: text.side,
            activeId: state.side, onSelect: state.setSide, c,
            items: [
                { id: 'front', label: text.front, color: '#1e88e5', disabled: !state.sideOffered.front },
                { id: 'back', label: text.back, color: '#e53935', disabled: !state.sideOffered.back },
            ],
        }),
    );
}

export function DelayQuantity({ c, text, quantity, onSelect }: { c: Palette; text: Text; quantity: string; onSelect: (value: string) => void }) {
    return h(ChoiceGroup, {
        label: text.quantity, activeId: quantity, onSelect, c,
        items: [
            { id: 'phase', label: text.phase, title: text.phaseTip },
            { id: 'gd', label: text.quantityShort.gd, title: text.gdTip },
            { id: 'gdd', label: text.quantityShort.gdd, title: text.gddTip },
            { id: 'cdc', label: text.quantityShort.cdc, title: text.cdcTip },
            { id: 'tod', label: text.quantityShort.tod, title: text.todTip },
        ],
    });
}

function GDSetup({ c, t, text, state, raw, autoRange }: SetupProps) {
    return h(SettingsMenu, {
        c, t, windowId: 'gdGddEvaluation', label: t.analysisChrome.settings, width: 300,
    },
        h(DelaySettingRows, { c, t, text, state, autoRange }),
        h(MaterialBandSetting, { c, t, checked: state.showMaterialBands, onChange: state.setShowMaterialBands }),
        h(SettingDivider, { c }),
        h(SamplingNote, { c, t, raw, sets: state.sets }),
    );
}

export function DelaySettingRows({ c, t, text, state, autoRange }: DelaySettingsProps) {
    return h(React.Fragment, null,
        h(SettingRow, { c, label: text.aoi },
            h(NumInput, {
                value: state.theta, min: 0, max: 89, step: 1, c, width: 60,
                onChange: state.setTheta,
            }),
        ),
        h(SettingDivider, { c }),
        h(SettingRow, { c, label: 'λ' },
            h(RangeField, {
                c, unit: t.units.nm,
                from: {
                    value: state.lamStart, positive: true, step: 10,
                    onChange: state.setLamStart,
                },
                to: {
                    value: state.lamEnd, positive: true, step: 10,
                    onChange: state.setLamEnd,
                },
            }),
        ),
        h(YAxisSetting, { c, text, state, autoRange }),
        h(SettingRow, { c, label: text.refLam },
            h(CheckField, {
                c, label: '', checked: state.showRef,
                onChange: event => state.setShowRef(event.target.checked),
            }),
            h(NumInput, {
                value: state.refLam, positive: true, step: 1, c, width: 64,
                onChange: state.setRefLam,
            }),
        ),
    );
}

/**
 * Vertical range. Auto is the robust range from autoYRange, which excludes the
 * divergence spikes at reflection minima; the count it excluded is reported in
 * the notice badge rather than here.
 */
function YAxisSetting({ c, text, state, autoRange }: Omit<DelaySettingsProps, 't'>) {
    const effective = autoRange?.range || [0, 1];
    const shown = (value: number | null) => Number.isFinite(value) ? value : null;
    const low = shown(state.yMin) ?? effective[0]!;
    const high = shown(state.yMax) ?? effective[1]!;
    const step = Math.max(1e-6, Math.abs(high - low) / 20);
    return h(SettingRow, { c, label: 'Y' },
        h(CheckField, {
            c, label: text.yAuto, checked: state.yAuto,
            onChange: (event) => {
                // Leaving Auto seeds the fields from what is on screen, so the
                // range does not jump when the checkbox is cleared.
                if (!event.target.checked) {
                    state.setYMin(Number(effective[0]!.toPrecision(6)));
                    state.setYMax(Number(effective[1]!.toPrecision(6)));
                }
                state.setYAuto(event.target.checked);
            },
        }),
        h(NumInput, {
            value: Number(low.toPrecision(6)), step, c, width: 64, disabled: state.yAuto,
            onChange: value => state.setYMin(value),
        }),
        h('span', { style: { color: c.textDim, fontSize: 11 } }, '–'),
        h(NumInput, {
            value: Number(high.toPrecision(6)), step, c, width: 64, disabled: state.yAuto,
            onChange: value => state.setYMax(value),
        }),
    );
}

/**
 * How the curve was sampled, and which dispersion models produced it, worded in
 * the language shown (materialModelText.js). Under All (`sets`) it speaks for
 * every curve drawn: the points added to all of them, and each model once,
 * since another environment can compute with another substrate, medium or
 * layer material.
 */
export function SamplingNote({ c, t, raw, sets }: { c: Palette; t: typeof en; raw: RawSpectrum | null; sets: State['sets'] }) {
    const text = t.gdgdd;
    const spectra = (sets ? sets.map(set => set.raw) : [raw]).filter((one): one is RawSpectrum => !!one);
    const models = joinModelNotes(...spectra).modelEntries.map(entry => modelEntryText(entry as Parameters<typeof modelEntryText>[0], t));
    const added = spectra.reduce((sum, one) => sum + (one.adaptivePointCount || 0), 0);
    const sampling = spectra.length ? text.samplingNote(added) : null;
    if (!sampling && !models.length) return null;
    return h('div', { style: { color: c.textDim, fontSize: 10, lineHeight: 1.5 } },
        sampling && h('div', { style: { color: c.accent } }, sampling),
        models.length > 0 && h('div', null, `${text.models}: ${models.join('; ')}`),
    );
}
