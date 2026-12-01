// The field list for one analysis window, built from its registry entry.
import { ANALYSIS_DEFAULTS } from '../../../../constants/analysisDefaults.js';
import { ColorRow, NumberRow, EnumRow, BooleanRow, ListRow } from './FieldRows.js';
import { SpectralRangeRows } from './SpectralRangeRows.js';
import type { Colors } from '../ui.js';
import type en from '../../../../constants/locales/en.js';

declare const React: typeof import('react');
export type Registry = { colors?: Record<string, string>; numbers?: Record<string, { min?: number; max?: number; step?: number; positive?: boolean }>; enums?: Record<string, { options: string[]; labelsAt?: string }>; lists?: Record<string, { maxLength: number }>; booleans?: Record<string, boolean> };
export type Resolved = { colors: Record<string, string>; numbers: Record<string, number>; enums: Record<string, string>; lists: Record<string, number[]>; booleans: Record<string, boolean> };
export type Change = (section: string, key: string, value: unknown) => void;
type Props = { windowId: string; resolved: Resolved; onChange: Change; c: Colors; t: typeof en };
const { createElement: h } = React;

// Numbered palette slots (`series3`, `mat7`, `env2`) are labelled by position;
// every other colour has a name in the locale table.
const PALETTE_KEY = /^(?:series|mat|env)(\d+)$/;

function paletteSlot(key: string) {
  const match = PALETTE_KEY.exec(key);
  return match ? Number(match[1]) : null;
}

// Field labels come from the locale: `savedFields` names the window controls,
// `fields` the colours and the spectral rows. Curve keys (T, R, A, Ts, gd, psi…)
// are symbols and deliberately untranslated, so they fall through as-is.
function fieldLabel(t: typeof en, key: string) {
  if (key === 'threads') return t.settings.threads;
  const slot = paletteSlot(key);
  if (slot !== null) return t.settings.analysis.paletteSlot(slot);
  return (t.settings.analysis.savedFields as Record<string, string>)[key] || (t.settings.analysis.fields as Record<string, string>)[key] || key;
}

// Most enums store the word the dropdown shows (`nm`, `front`, `D65`), so the
// stored value is its own label. An enum whose values are internal ids instead
// names the locale table that spells them out, in the window's own namespace so
// Settings and the window read the same words.
function optionLabels(t: typeof en, spec: { labelsAt?: string }) {
  if (!spec.labelsAt) return null;
  return spec.labelsAt.split('.').reduce<unknown>((node, step) => (node as Record<string, unknown> | null)?.[step], t) as Record<string, string> | null;
}

const groupTitleStyle = (c: Colors): import('react').CSSProperties => ({
  fontSize: '11px', fontWeight: '600', color: c.textDim,
  textTransform: 'uppercase', letterSpacing: '0.5px',
  marginTop: '14px', marginBottom: '2px',
});

const groupHintStyle = (c: Colors): import('react').CSSProperties => ({
  fontSize: '11px', color: c.textDim, marginBottom: '6px', lineHeight: 1.4,
});

const ColorGroup = ({ title, hint, keys, resolved, onChange, c, t }: Omit<Props, 'windowId'> & { title: string; hint?: string; keys: string[] }) =>
  keys.length === 0 ? null : h('div', null,
    h('div', { style: groupTitleStyle(c) }, title),
    hint && h('div', { style: groupHintStyle(c) }, hint),
    keys.map(key => h(ColorRow, {
      key,
      c,
      label: fieldLabel(t, key),
      value: resolved.colors[key]!,
      onChange: (value) => onChange('colors', key, value),
    }))
  );

export const WindowFields = ({ windowId, resolved, onChange, c, t }: Props) => {
  const registry = (ANALYSIS_DEFAULTS as Record<string, Registry>)[windowId];
  if (!registry) return null;

  // A window that lets the range be entered in another unit needs unit-aware
  // fields rather than plain numbers, because the values are stored in nm, or
  // a step in cm⁻¹, but shown in the chosen unit. Those are then left out of
  // the plain rows.
  const unitAware = !!registry.enums?.spectralUnit;
  const SPECTRAL = ['lambdaStart', 'lambdaEnd', 'lambdaStep', 'wavenumberStep', 'spectralUnit'];
  const plain = ([key]: [string, unknown]) => !unitAware || !SPECTRAL.includes(key);

  const colorKeys = Object.keys(registry.colors || {});
  // A window with a palette of its own besides the environment palette, such
  // as the Admittance Diagram's material palette, shows the two apart.
  const paletteKeys = colorKeys.filter(key => paletteSlot(key) !== null);
  const environmentKeys = paletteKeys.filter(key => key.startsWith('env'));
  const apart = environmentKeys.length > 0 && environmentKeys.length < paletteKeys.length;
  const numbers = Object.entries(registry.numbers || {}).filter(plain);
  const enums = Object.entries(registry.enums || {}).filter(plain);
  const lists = Object.entries(registry.lists || {});
  const booleans = Object.keys(registry.booleans || {});
  const hasControls =
    unitAware || numbers.length + enums.length + lists.length + booleans.length > 0;

  return h('div', null,
    h(ColorGroup, {
      title: t.settings.analysis.curveColors,
      keys: colorKeys.filter(key => paletteSlot(key) === null),
      resolved, onChange, c, t,
    }),
    h(ColorGroup, {
      title: t.settings.analysis.palette,
      hint: t.settings.analysis.paletteHint,
      keys: apart ? paletteKeys.filter(key => !environmentKeys.includes(key)) : paletteKeys,
      resolved, onChange, c, t,
    }),
    apart && h(ColorGroup, {
      title: t.settings.analysis.environmentPalette,
      keys: environmentKeys,
      resolved, onChange, c, t,
    }),
    hasControls && h('div', null,
      h('div', { style: groupTitleStyle(c) }, t.settings.analysis.windowControls),
      h('div', { style: groupHintStyle(c) }, t.settings.analysis.windowControlsHint),
      unitAware && h(SpectralRangeRows, { registry, resolved, onChange, c, t }),
      numbers.map(([key, spec]) => h(NumberRow, {
        key,
        c,
        label: fieldLabel(t, key),
        value: resolved.numbers[key]!,
        spec,
        onChange: (value) => onChange('numbers', key, value),
      })),
      enums.map(([key, spec]) => {
        const browserThreads = key === 'threads' && spec.options.length === 1;
        return h(EnumRow, {
          key,
          c,
          label: fieldLabel(t, key),
          value: resolved.enums[key]!,
          spec,
          disabled: browserThreads,
          optionLabels: browserThreads ? { auto: t.errorAnalysis.browserThread } : optionLabels(t, spec),
          onChange: (value) => onChange('enums', key, value),
        });
      }),
      lists.map(([key, spec]) => h(ListRow, {
        key,
        c,
        label: fieldLabel(t, key),
        value: resolved.lists[key]!,
        spec,
        onChange: (value) => onChange('lists', key, value),
      })),
      booleans.map(key => h(BooleanRow, {
        key,
        c,
        label: fieldLabel(t, key),
        value: resolved.booleans[key]!,
        onChange: (value) => onChange('booleans', key, value),
      }))
    )
  );
};
