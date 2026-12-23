import {
    SPECTRAL_UNIT_IDS, spectralRangeControl, spectralStepControl, toNm,
} from '../../../../utils/physics/spectralAxis.js';
import { CheckField, CurveToggleGroup, NumInput, SelectField } from '../chrome/controls.js';
import { MaterialBandSetting } from '../chrome/materialBands.js';
import { SettingDivider, SettingRow, SettingsMenu } from '../chrome/popover.js';
import { AoiChips } from './AoiChips.js';
import { Y_SCALE_IDS, yRangeControl, yScaleOf } from './yScale.js';
import type { ComponentProps, Dispatch, SetStateAction } from 'react';
import type { SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
export type Colors = ComponentProps<typeof SettingsMenu>['c'] & ComponentProps<typeof AoiChips>['c'] & ComponentProps<typeof CurveToggleGroup>['c'];
type Params = { lambdaStart: number; lambdaEnd: number; lambdaStep: number; wavenumberStep: number; thetas: number[] };
type Words = ComponentProps<typeof AoiChips>['oe'] & { stepIn: (unit: string) => string; yAuto: string; aoi: string };
type SpectralProps = { c: Colors; oe: Words; units: Record<SpectralUnitId, string>; params: Params; setParams: Dispatch<SetStateAction<Params>>; spectralUnit: string; setSpectralUnit: (value: string) => void };
type VerticalProps = { c: Colors; oe: Words; yAuto: boolean; setYAuto: (value: boolean) => void; yMin: number; setYMin: (value: number) => void; yMax: number; setYMax: (value: number) => void; yScale: string; setYScale: (value: string) => void; quantity?: string };
export type SetupProps = Omit<SpectralProps, 'units'> & VerticalProps & { setThetas: (values: number[]) => void; t: typeof en;
    showMaterialBands: boolean; setShowMaterialBands: (value: boolean) => void };

const { createElement: h } = React;

/**
 * The spectral range in the chosen unit, its step in that unit, and the unit
 * itself. Shared with the report's spectrum block.
 */
export function SpectralRange({ c, oe, units, params, setParams, spectralUnit, setSpectralUnit }: SpectralProps) {
    const range = spectralRangeControl(spectralUnit, params.lambdaStart, params.lambdaEnd);
    const step = spectralStepControl(spectralUnit, params);
    return h(React.Fragment, null,
        h(SettingRow, { c, label: range.symbol },
            h(NumInput, {
                value: range.start, positive: true, step: range.step, c, width: 62,
                onChange: value => setParams(current => ({
                    ...current, lambdaStart: toNm(value!, spectralUnit)
                }))
            }),
            h('span', { style: { color: c.textDim, fontSize: 11 } }, '–'),
            h(NumInput, {
                value: range.end, positive: true, step: range.step, c, width: 62,
                onChange: value => setParams(current => ({
                    ...current, lambdaEnd: toNm(value!, spectralUnit)
                }))
            }),
            h(SelectField, {
                c, value: spectralUnit, onChange: setSpectralUnit,
                options: SPECTRAL_UNIT_IDS.map(id => ({ id, label: units[id] })),
            }),
        ),
        h(SettingRow, { c, label: oe.stepIn(units[step.unit]) },
            h(NumInput, {
                value: step.value, positive: true, step: step.arrow, c, width: 72,
                onChange: value => setParams(current => ({ ...current, ...step.patch(value!) }))
            }),
        ),
    );
}

const Y_BOUNDS = { min: -10, max: 200 };

// The bounds stay in place while Auto is on, disabled rather than hidden, so
// ticking the box does not resize the panel under the pointer. They are stored
// as percentages whichever unit is selected, so the two ends of the range keep
// their meaning when the unit changes under them. Shared with the report's
// spectrum block.
export function VerticalRange({ c, oe, yAuto, setYAuto, yMin, setYMin, yMax, setYMax, yScale, setYScale, quantity }: VerticalProps) {
    const range = yRangeControl(yScale, yMin, yMax, Y_BOUNDS);
    return h(SettingRow, { c, label: 'Y' },
        h(CheckField, {
            c, label: oe.yAuto, checked: yAuto,
            onChange: event => setYAuto(event.target.checked),
        }),
        h(NumInput, {
            value: range.start!, min: range.min, max: range.max, step: range.step,
            c, width: 56, disabled: yAuto,
            onChange: value => setYMin(range.clampMin(value!))
        }),
        h('span', { style: { color: c.textDim, fontSize: 11 } }, '–'),
        h(NumInput, {
            value: range.end!, min: range.min, max: range.max, step: range.step,
            c, width: 56, disabled: yAuto,
            onChange: value => setYMax(range.clampMax(value!))
        }),
        h(SelectField, {
            c, value: yScaleOf(yScale).id, onChange: setYScale,
            options: Y_SCALE_IDS.filter(id => id !== 'OD' || quantity == null || quantity === 'T')
                .map(id => ({ id, label: yScaleOf(id).short })),
        }),
    );
}

/**
 * Everything the spectrum is computed and drawn over: the angles, the spectral
 * range and step, and the vertical range.
 */
export function SetupPanel(props: SetupProps) {
    const { c, t, oe, params, setThetas } = props;
    return h(SettingsMenu, {
        c, t, windowId: 'opticalEvaluation', label: t.analysisChrome.settings, width: 340,
    },
        h(SettingRow, { c, label: oe.aoi, wrap: true },
            h(AoiChips, { values: params.thetas, onChange: setThetas, c, oe }),
        ),
        h(SettingDivider, { c }),
        h(SpectralRange, { ...props, units: t.units }),
        h(VerticalRange, props),
        h(MaterialBandSetting, { c, t, checked: props.showMaterialBands, onChange: props.setShowMaterialBands }),
    );
}
