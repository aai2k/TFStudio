import type { CSSProperties, ReactNode } from 'react';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');
type NumericProps = { label: ReactNode; value: number | null; min?: number; max?: number; positive?: boolean; step?: number; onChange: (value: number | null) => void; c: Palette; suffix?: ReactNode; width?: number; hint?: ReactNode };

import { Checkbox } from '../../../ui/Checkbox.js';
import { NumberField } from '../../../ui/numberField.js';

const { createElement: h } = React;

export function fieldLabel(c: Palette): CSSProperties { return { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: c.textDim }; }
export function inputStyle(c: Palette, w: CSSProperties['width']): CSSProperties { return { width: w, padding: '6px 8px', fontSize: 13, backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}`, borderRadius: 4, outline: 'none' }; }

// Takes a comma or a dot decimal on Enter or when left; `NumberField` has the
// rules. `positive` is for a quantity with no bound but zero, such as a
// wavelength.
export function NumField({ label, value, min, max, positive, step, onChange, c, suffix, width = 110, hint }: NumericProps) {
    return h('label', { style: fieldLabel(c) },
        h('span', {}, label),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
            h(NumberField, { spin: true, c, value, min, max, positive, step, onChange, style: inputStyle(c, width) }),
            suffix && h('span', { style: { fontSize: 12, color: c.textDim } }, suffix)),
        hint && h('span', { style: { fontSize: 10.5, color: c.textDim, opacity: 0.85 } }, hint));
}
export function IntField({ label, value, min, max, onChange, c, hint }: NumericProps) {
    return h('label', { style: fieldLabel(c) },
        h('span', {}, label),
        h(NumberField, { spin: true, c, value, min, max, step: 1, integer: true, onChange, style: inputStyle(c, 90) }),
        hint && h('span', { style: { fontSize: 10.5, color: c.textDim, opacity: 0.85 } }, hint));
}
export function CheckField({ label, value, onChange, c, hint }: { label: ReactNode; value: boolean; onChange: (value: boolean) => void; c: Palette; hint?: ReactNode }) {
    return h('label', { style: { ...fieldLabel(c), cursor: 'pointer' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h(Checkbox, { c, checked: !!value, onChange: (e) => onChange(e.target.checked) }),
            h('span', {}, label)),
        hint && h('span', { style: { fontSize: 10.5, color: c.textDim, opacity: 0.85 } }, hint));
}
/**
 * Linear / log switch for a spectrum plot. Every OptiLayer build has one, and a
 * rejection edge at a tenth of a percent is invisible on a linear axis.
 */
export function AxisToggle({ value, onChange, c, t }: { value: boolean; onChange: (value: boolean) => void; c: Palette; t: typeof en }) {
    const T = t.filterDesign;
    const btn = (on: boolean, label: string, next: boolean, radius: string) => h('button', {
        key: radius, onClick: () => onChange(next),
        style: {
            padding: '2px 9px', fontSize: 11, cursor: 'pointer', border: `1px solid ${c.border}`,
            backgroundColor: on ? c.accent : c.bg, color: on ? '#fff' : c.text, borderRadius: radius,
        },
    }, label);
    return h('div', { style: { display: 'flex', justifyContent: 'flex-end' } },
        btn(!value, T.axisLinear, false, '3px 0 0 3px'),
        btn(value, T.axisLog, true, '0 3px 3px 0'));
}

export function StepHeader({ step, title, c, T }: { step: number; title: ReactNode; c: Palette; T: typeof en.filterDesign }) {
    return h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0 12px', borderBottom: `1px solid ${c.border}`, marginBottom: 12 } },
        h('div', { style: { fontSize: 11, color: c.textDim, letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 } }, T.stepOf(step, 6)),
        h('div', { style: { fontSize: 16, fontWeight: 600, color: c.text } }, title));
}
