// Generic rows for one analysis-window setting, rendered from the registry so a
// new field is a registry entry rather than new UI.
import { listAngle } from '../../../../constants/analysisDefaults.js';
import { Checkbox } from '../../../ui/Checkbox.js';
import { NumberField } from '../../../ui/numberField.js';
import { selectStyle } from '../ui.js';
import type { Colors } from '../ui.js';

declare const React: typeof import('react');
type Base = { c: Colors & { accent?: string }; label: string };
const { createElement: h } = React;

const rowStyle: import('react').CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 0',
};

const nameStyle = (c: Colors): import('react').CSSProperties => ({ flex: 1, fontSize: '13px', color: c.text });

const Row = ({ c, label, children }: Base & { children?: import('react').ReactNode }) =>
  h('div', { style: rowStyle },
    h('span', { style: nameStyle(c) }, label),
    children);

export const ColorRow = ({ c, label, value, onChange }: Base & { value: string; onChange: (value: string) => void }) =>
  h(Row, { c, label },
    h('input', {
      type: 'color',
      value,
      onChange: (e) => onChange(e.target.value.toLowerCase()),
      style: {
        width: '44px', height: '26px', padding: 0, cursor: 'pointer',
        backgroundColor: 'transparent', border: `1px solid ${c.border}`, borderRadius: '4px',
      },
    }),
    h('code', { style: { fontSize: '11px', color: c.textDim, width: '62px' } }, value));

// Commits on blur or Enter, never while the field is being typed into: a field
// that rewrites itself on every keystroke cannot be cleared and retyped, and a
// half-typed number is not the number meant. Out-of-range entries are clamped;
// unparseable ones revert, as does zero or less for a `positive` spec.
export const NumberRow = ({ c, label, value, spec, onChange }: Base & { value: number; spec: { min?: number; max?: number; step?: number; positive?: boolean; integer?: boolean }; onChange: (value: number | null) => void }) =>
  h(Row, { c, label },
    h(NumberField, {
      value,
      min: spec.min,
      max: spec.max,
      step: spec.step,
      positive: spec.positive,
      integer: spec.integer,
      spin: true,
      c,
      onChange,
      style: { ...selectStyle(c), width: '120px', padding: '6px 8px', textAlign: 'right' },
    }));

// Most enums store the word they show, so the option is its own label.
// `optionLabels` covers the ones whose stored values are internal ids.
export const EnumRow = ({ c, label, value, spec, optionLabels, onChange, disabled }: Base & { value: string; spec: { options: string[] }; optionLabels?: Record<string, string> | null; onChange: (value: string) => void; disabled?: boolean }) =>
  h(Row, { c, label },
    h('select', {
      value, disabled,
      onChange: (e: import('react').ChangeEvent<HTMLSelectElement>) => onChange(e.target.value),
      style: { ...selectStyle(c), width: '120px', padding: '6px 8px' },
    }, spec.options.map(option =>
      h('option', { key: option, value: option }, optionLabels?.[option] || option))));

export const BooleanRow = ({ c, label, value, onChange }: Base & { value: boolean; onChange: (value: boolean) => void }) =>
  h(Row, { c, label },
    h(Checkbox, { c, checked: !!value, onChange: (e) => onChange(e.target.checked) }));

// A list is typed as separated numbers and committed only when the whole thing
// parses, so a half-typed entry never reaches the window. Every list here is of
// angles, each kept as the angle chips keep it, to 0.1°. Out-of-range and
// duplicate entries are dropped rather than rejecting the edit outright.
export const ListRow = ({ c, label, value, spec, onChange }: Base & { value: number[]; spec: { maxLength: number }; onChange: (value: number[]) => void }) => {
  const { useState, useEffect } = React;
  const text = (value || []).join(', ');
  const [raw, setRaw] = useState(text);
  useEffect(() => { setRaw(text); }, [text]);

  const commit = () => {
    const parsed = raw.split(/[,;\s]+/).filter(Boolean).map(parseFloat);
    const clean = parsed
      .map(listAngle)
      .filter(entry => entry !== null)
      .filter((entry, index, all) => all.indexOf(entry) === index)
      .slice(0, spec.maxLength);
    if (clean.length > 0) onChange(clean);
    else setRaw(text);
  };

  return h(Row, { c, label },
    h('input', {
      type: 'text',
      value: raw,
      onChange: (e) => setRaw(e.target.value),
      onBlur: commit,
      onKeyDown: (e) => { if (e.key === 'Enter') commit(); },
      style: { ...selectStyle(c), width: '120px', padding: '6px 8px', textAlign: 'right' },
    }));
};
