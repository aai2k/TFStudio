import { useId, useState } from 'react';
import { ActionButton, SelectField } from '../../components/windows/analysis/chrome/controls.js';
import { NumberField } from '../../components/ui/numberField.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';
import { higherAsphereOrders } from './asphere.js';
import { baseCurvePower, baseCurvePresets, type GeometrySettings } from './geometry.js';

type Props = {
    c: Palette;
    w: typeof en.coatingAppearance;
    units: typeof en.units;
    settings: GeometrySettings;
    change: (part: Partial<GeometrySettings>) => void;
};

function SurfaceNumber({ c, label, unit, value, step, onChange }: {
    c: Palette; label: string; unit?: string; value: number; step: number; onChange: (value: number) => void;
}) {
    const unitId = useId();
    return <label className="appearance-field">
        <span>{label}{unit && <> <span id={unitId}>({unit})</span></>}</span>
        <NumberField aria-label={label} aria-describedby={unit ? unitId : undefined} c={c} value={value} step={step} spin
            onChange={next => { if (next !== null) onChange(next); }}/>
    </label>;
}

// Store only the signed radius. Selecting 1/R changes the display without rounding the radius.
const reciprocal = (value: number) => value === 0 ? 0 : 1 / value;

const glyphs = (number: number, digits: string) => String(number).replace(/\d/g, digit => digits[Number(digit)]!);

function HigherTerms({ c, w, units, settings, change, face }: Props & { face: 'front' | 'back' }) {
    const key = `${face}HigherTerms` as const;
    const terms = settings[key];
    const aperture = settings.diameterMm / 2;
    return <details className="appearance-higher-terms">
        <summary>{w.higherAsphereTerms}</summary>
        <div>
            {higherAsphereOrders.map((order, i) => <SurfaceNumber key={order} c={c}
                label={`A${glyphs(order, '₀₁₂₃₄₅₆₇₈₉')}`} unit={`${units.mm}⁻${glyphs(order - 1, '⁰¹²³⁴⁵⁶⁷⁸⁹')}`}
                value={terms?.[i] ?? 0} step={.01 / aperture ** order}
                onChange={value => change({ [key]: higherAsphereOrders.map((_, j) => i === j ? value : terms?.[j] ?? 0) })}/>)}
        </div>
    </details>;
}

function FacePrescription({ c, w, units, settings, change, face }: Props & { face: 'front' | 'back' }) {
    const [mode, setMode] = useState('radius');
    const isCurvature = mode === 'curvature';
    const front = face === 'front';
    const radiusKey = `${face}RadiusMm` as const;
    const radius = settings[radiusKey];
    const label = isCurvature ? (front ? w.frontCurvature : w.backCurvature) : (front ? w.frontRadius : w.backRadius);
    const coefficients = [
        { key: `${face}Conic`, label: w.conic, step: .1 },
        { key: `${face}A4Mm3`, label: 'A₄', unit: units.mm3Inverse, step: 1e-6 },
        { key: `${face}A6Mm5`, label: 'A₆', unit: units.mm5Inverse, step: 1e-9 },
    ] as const;
    return <fieldset className="appearance-surface">
        <legend>{front ? w.frontFace : w.rearFace}</legend>
        <label className="appearance-field"><span>{w.surfaceInput}</span>
            <SelectField c={c} value={mode} onChange={setMode} width="100%" options={[
                { id: 'radius', label: `R (${units.mm})` }, { id: 'curvature', label: `1/R (${units.mmInverse})` },
            ]}/>
        </label>
        <SurfaceNumber key={mode} c={c} label={label} unit={isCurvature ? units.mmInverse : units.mm}
            value={isCurvature ? reciprocal(radius) : radius} step={isCurvature ? .001 : 1}
            onChange={value => {
                const inverse = reciprocal(value);
                if (Number.isFinite(inverse)) change({ [radiusKey]: isCurvature ? inverse : value });
            }}/>
        {settings.shape === 'asphere' && coefficients.map(({ key, ...field }) =>
            <SurfaceNumber key={key} c={c} {...field} value={settings[key] ?? 0}
                onChange={value => change({ [key]: value })}/>)}
        {settings.shape === 'asphere' && <HigherTerms {...{ c, w, units, settings, change, face }}/>}
    </fieldset>;
}

export function SurfaceControls(props: Props) {
    const { c, w, units, settings, change } = props;
    const power = baseCurvePower(settings);
    const setPower = (baseCurveD: number) => change({ shape: 'base', baseCurveD });
    if (power !== undefined) return <>
        <SurfaceNumber c={c} label={w.baseCurve} unit={units.diopter} value={power} step={.25} onChange={setPower}/>
        <div className="appearance-base-presets">
            {baseCurvePresets.map(preset => <ActionButton key={preset} c={c} label={`+${preset} ${units.diopter}`}
                onClick={() => setPower(preset)}/>)}
        </div>
        <small>{w.baseCurveHint} {w.adjustableBaseHint}</small>
    </>;
    if (settings.shape === 'custom' || settings.shape === 'asphere') return <>
        <FacePrescription {...props} face="front"/>
        <FacePrescription {...props} face="back"/>
        <small>{settings.shape === 'asphere' ? w.asphereHint : w.radiusHint}</small>
    </>;
    return null;
}
