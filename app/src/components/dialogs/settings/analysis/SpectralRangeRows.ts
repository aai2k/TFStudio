// A spectral range and its step shown in whichever spectral unit is selected.
//
// The range is stored in nanometres because the physics engine always works in
// vacuum wavelength; only the display converts. cm⁻¹, THz and eV are reciprocal
// in λ, so converting a range in those units reverses its ends, and the writes
// below re-order the pair so the stored nm range always runs low to high.
import {
    SPECTRAL_UNITS, fromNm, spectralStepControl, switchSpectralUnit, toNm,
} from '../../../../utils/physics/spectralAxis.js';
import { EnumRow } from './FieldRows.js';
import { NumberField } from '../../../ui/numberField.js';
import { selectStyle } from '../ui.js';
import type { Colors } from '../ui.js';
import type { Registry, Resolved, Change } from './WindowFields.js';
import type { SpectralUnitId } from '../../../../utils/physics/spectralAxis.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h } = React;

const rowStyle: import('react').CSSProperties = { display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 0' };

const STEP_DECIMALS: Record<string, number> = { nm: 2, um: 4, cm1: 0, THz: 2, eV: 4 };

// The unit's own decimals, or more for a small value so it keeps three
// significant figures: 0.3 nm is not shown as 0.
function displayValue(nm: number, unit: string) {
    const value = fromNm(nm, unit);
    const decimals = Math.max(SPECTRAL_UNITS[unit as SpectralUnitId]?.decimals ?? 0, 2 - Math.floor(Math.log10(Math.abs(value))));
    return Number(value.toFixed(Math.min(100, decimals)));
}

// Commits on blur or Enter. Committing per keystroke is worse here than
// anywhere else: the two ends are written as a pair, so a half-typed 9 on its
// way to 900 would be taken as 9 and swapped with the other end before the
// next digit arrived. Zero or less reverts, like unparseable text.
function ValueRow({ c, label, value, step, onCommit }: { c: Colors; label: string; value: number; step: number; onCommit: (value: number | null) => void }) {
    return h('div', { style: rowStyle },
        h('span', { style: { flex: 1, fontSize: '13px', color: c.text } }, label),
        h(NumberField, {
            value,
            step,
            positive: true,
            spin: true,
            c,
            onChange: onCommit,
            style: { ...selectStyle(c), width: '120px', padding: '6px 8px', textAlign: 'right' },
        }));
}

// `registry` is the owning window's entry, so the arrow-key steps are the ones
// that window declares rather than a set shared by every window.
export const SpectralRangeRows = ({ registry, resolved, onChange, c, t }: { registry: Registry; resolved: Resolved; onChange: Change; c: Colors; t: typeof en }) => {
    const unit = resolved.enums.spectralUnit!;
    const unitSymbol = t.units[SPECTRAL_UNITS[unit as SpectralUnitId] ? unit as SpectralUnitId : 'nm'];
    const { lambdaStart, lambdaEnd } = resolved.numbers as { lambdaStart: number; lambdaEnd: number };
    const step = spectralStepControl(unit, resolved.numbers as Parameters<typeof spectralStepControl>[1]);

    // Write both ends together so a reciprocal unit cannot leave start > end.
    // Rounded to twelve significant figures, which drops float residue from the
    // unit conversion and keeps a wavelength of any size.
    const commitEdge = (edge: string) => (entered: number | null) => {
        const asNm = toNm(entered as number, unit);
        const other = edge === 'start' ? lambdaEnd : lambdaStart;
        onChange('numbers', 'lambdaStart', Number(Math.min(asNm, other).toPrecision(12)));
        onChange('numbers', 'lambdaEnd', Number(Math.max(asNm, other).toPrecision(12)));
    };

    // The step is entered in the unit too. In cm⁻¹, THz and eV the points are
    // evenly spaced in that unit, so its step is stored apart from the nm one,
    // and switching between the two kinds of unit converts it, as the window's
    // own unit switch does.
    const commitPatch = (patch: object) => {
        for (const [key, value] of Object.entries(patch)) {
            onChange(key === 'spectralUnit' ? 'enums' : 'numbers', key, value);
        }
    };
    const commitStep = (entered: number | null) => commitPatch(step.patch(entered as number));
    const commitUnit = (value: string) => commitPatch(switchSpectralUnit({ ...resolved.numbers, spectralUnit: unit } as Parameters<typeof switchSpectralUnit>[0], value));

    const decimals = STEP_DECIMALS[unit] ?? 2;
    const edgeStep = Math.pow(10, -decimals) * 10;

    return h('div', null,
        h(EnumRow, {
            c,
            label: t.settings.analysis.fields.spectralUnit,
            value: unit,
            spec: registry.enums!.spectralUnit!,
            optionLabels: t.units,
            onChange: commitUnit,
        }),
        h(ValueRow, {
            c,
            label: t.settings.analysis.rangeFrom(unitSymbol),
            value: displayValue(lambdaStart, unit),
            step: edgeStep,
            onCommit: commitEdge('start'),
        }),
        h(ValueRow, {
            c,
            label: t.settings.analysis.rangeTo(unitSymbol),
            value: displayValue(lambdaEnd, unit),
            step: edgeStep,
            onCommit: commitEdge('end'),
        }),
        h(ValueRow, {
            c,
            label: t.settings.analysis.rangeStep(unitSymbol),
            value: step.value,
            step: step.arrow,
            onCommit: commitStep,
        }),
        unit !== 'nm' && h('span', {
            style: { display: 'block', fontSize: '11px', color: c.textDim, marginTop: '6px' },
        }, t.settings.analysis.storedInNm(displayValue(lambdaStart, 'nm'), displayValue(lambdaEnd, 'nm')))
    );
};
