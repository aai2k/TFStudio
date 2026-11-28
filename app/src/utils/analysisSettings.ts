/**
 * Resolve the analysis-window display settings a window should start with.
 *
 * Stored overrides are merged over the factory registry in
 * constants/analysisDefaults.js. Anything the registry does not declare for a
 * window is dropped: a settings file written by a newer version, or hand-edited,
 * must not be able to push an unknown key or a malformed value into a plot.
 * Overrides for a window the registry does not have at all are never resolved,
 * only carried through as they were stored, so a newer release that has the
 * window finds them again.
 */
import { ANALYSIS_DEFAULTS, listAngle, numberAllowed } from '../constants/analysisDefaults.js';

export type AnalysisSection = 'colors' | 'numbers' | 'enums' | 'booleans' | 'lists';
export type AnalysisOverrides = Record<string, Partial<Record<AnalysisSection, Record<string, unknown>>>>;
type NumberSpec = { def: number; positive?: boolean; min?: number; max?: number };
type EnumSpec = { def: string; options: string[] };
type ListSpec = { def: number[]; min: number; max: number; maxLength: number };
type Registry = { colors?: Record<string, string>; numbers?: Record<string, NumberSpec>; enums?: Record<string, EnumSpec>; booleans?: Record<string, boolean>; lists?: Record<string, ListSpec> };
type Spec = string | boolean | NumberSpec | EnumSpec | ListSpec;
type Resolved = { colors: Record<string, string>; numbers: Record<string, number>; enums: Record<string, string>; booleans: Record<string, boolean>; lists: Record<string, number[]> };
const registries: Record<string, Registry> = ANALYSIS_DEFAULTS;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function resolveColors(defaults: Record<string, string>, stored?: Record<string, unknown>) {
  const out: Record<string, string> = {};
  for (const [key, def] of Object.entries(defaults)) {
    const value = stored?.[key];
    out[key] = typeof value === 'string' && HEX_COLOR.test(value) ? value.toLowerCase() : def;
  }
  return out;
}

// Out-of-range and non-finite values fall back to the factory default rather
// than being clamped: a stored 0 nm step would otherwise silently become the
// minimum and hang the caller in a long loop.
function resolveNumbers(defaults: Record<string, NumberSpec>, stored?: Record<string, unknown>) {
  const out: Record<string, number> = {};
  for (const [key, spec] of Object.entries(defaults)) {
    const value = stored?.[key];
    out[key] = typeof value === 'number' && numberAllowed(spec, value) ? value : spec.def;
  }
  return out;
}

function resolveEnums(defaults: Record<string, EnumSpec>, stored?: Record<string, unknown>) {
  const out: Record<string, string> = {};
  for (const [key, spec] of Object.entries(defaults)) {
    const value = stored?.[key];
    out[key] = typeof value === 'string' && spec.options.includes(value) ? value : spec.def;
  }
  return out;
}

function resolveBooleans(defaults: Record<string, boolean>, stored?: Record<string, unknown>) {
  const out: Record<string, boolean> = {};
  for (const [key, def] of Object.entries(defaults)) {
    const value = stored?.[key];
    out[key] = typeof value === 'boolean' ? value : def;
  }
  return out;
}

// A list is kept only when every entry is a usable number: one bad value makes
// the whole list suspect, and a partly applied angle set would be worse than
// the shipped one.
function resolveLists(defaults: Record<string, ListSpec>, stored?: Record<string, unknown>) {
  const out: Record<string, number[]> = {};
  for (const [key, spec] of Object.entries(defaults)) {
    const value = stored?.[key];
    const usable = Array.isArray(value) && value.length > 0
      && value.length <= spec.maxLength
      && value.every(entry => typeof entry === 'number' && Number.isFinite(entry)
        && entry >= spec.min && entry <= spec.max);
    out[key] = usable ? [...value] : [...spec.def];
  }
  return out;
}

// Color Evaluation took one angle up to 2.0.0, saved as `numbers.theta`, and
// takes a list now. A saved angle with no saved list opens as a list of that
// one angle, so an upgrade does not lose it.
function withAngleAsList(windowId: string, overrides: Partial<Record<AnalysisSection, Record<string, unknown>>>) {
  const angle = listAngle(overrides.numbers?.theta);
  if (windowId !== 'colorEvaluation' || overrides.lists?.thetas || angle === null) return overrides;
  return { ...overrides, lists: { ...overrides.lists, thetas: [angle] } };
}

/**
 * Resolved settings for one window.
 *
 * @param {string} windowId  key into the registry
 * @param {object} [stored]  the `analysis` block from the preferences file
 * @returns {{colors, numbers, enums, booleans, lists}}
 *          Empty sections for a window the registry does not declare.
 */
export function resolveAnalysisSettings(windowId: string, stored?: AnalysisOverrides | null): Resolved {
  const registry = registries[windowId];
  if (!registry) return { colors: {}, numbers: {}, enums: {}, booleans: {}, lists: {} };
  const overrides = withAngleAsList(windowId, stored?.[windowId] || {});
  return {
    colors:   resolveColors(registry.colors     || {}, overrides.colors),
    numbers:  resolveNumbers(registry.numbers   || {}, overrides.numbers),
    enums:    resolveEnums(registry.enums       || {}, overrides.enums),
    booleans: resolveBooleans(registry.booleans || {}, overrides.booleans),
    lists:    resolveLists(registry.lists       || {}, overrides.lists),
  };
}

/**
 * The values one window starts from: everything the registry declares for it,
 * flattened out of its sections with the overrides already applied.
 *
 * A session store is rebased onto this, so what Settings shows and what the
 * window opens with are one set of values read two ways.
 */
export function resolvedWindowValues(windowId: string, stored?: AnalysisOverrides | null) {
  const resolved = resolveAnalysisSettings(windowId, stored);
  return {
    ...resolved.numbers, ...resolved.enums, ...resolved.booleans, ...resolved.lists,
  };
}

/** Just the curve colours, the common case for a figure module. */
export function resolveAnalysisColors(windowId: string, stored?: AnalysisOverrides | null) {
  return resolveAnalysisSettings(windowId, stored).colors;
}

// A colour or a boolean is its own factory value; a number, an enum or a list
// carries one under `def`.
function factoryValue(section: AnalysisSection, spec: Spec) {
  return section === 'colors' || section === 'booleans' ? spec : (spec as NumberSpec | EnumSpec | ListSpec).def;
}

function sameAsFactory(section: AnalysisSection, spec: Spec, value: unknown) {
  const factory = factoryValue(section, spec);
  if (section !== 'lists') return value === factory;
  return Array.isArray(value) && Array.isArray(factory) && value.length === factory.length
    && value.every((entry, index) => entry === factory[index]);
}

// The stored entries for windows the registry does not declare, as they were.
function undeclaredWindows(stored?: AnalysisOverrides | null): AnalysisOverrides {
  return Object.fromEntries(Object.entries(stored || {})
    .filter(([windowId]) => !Object.hasOwn(ANALYSIS_DEFAULTS, windowId)));
}

/**
 * Keep only valid, non-default overrides for the windows the registry declares,
 * and the entries for windows it does not declare as they were stored.
 * This also migrates settings written by older releases when a curve or field
 * is removed, so obsolete entries do not leave a false "modified" marker.
 */
export function sanitizeAnalysisOverrides(stored?: AnalysisOverrides | null) {
  const clean = undeclaredWindows(stored);
  for (const [windowId, registry] of Object.entries(registries)) {
    if (!stored?.[windowId]) continue;
    const resolved = resolveAnalysisSettings(windowId, stored);
    const windowOverrides: Partial<Record<AnalysisSection, Record<string, unknown>>> = {};

    for (const section of ['colors', 'numbers', 'enums', 'booleans', 'lists'] as const) {
      const declared = registry[section] || {};
      const bucket: Record<string, unknown> = {};
      for (const [key, spec] of Object.entries(declared)) {
        const value = resolved[section][key];
        if (!sameAsFactory(section, spec, value)) bucket[key] = value;
      }
      if (Object.keys(bucket).length > 0) windowOverrides[section] = bucket;
    }

    if (Object.keys(windowOverrides).length > 0) clean[windowId] = windowOverrides;
  }
  return clean;
}

/**
 * Store one field, dropping it from the override block when it matches the
 * factory default so an untouched setting leaves nothing behind and keeps
 * following the shipped value if that changes in a later release.
 */
export function setAnalysisOverride(stored: AnalysisOverrides | null | undefined, windowId: string, section: AnalysisSection, key: string, value: unknown) {
  const registry = registries[windowId];
  const clean = sanitizeAnalysisOverrides(stored);
  if (!registry?.[section] || !(key in registry[section])) return clean;

  const spec = registry[section][key]!;

  const next = { ...clean };
  const win = { ...(next[windowId] || {}) };
  const bucket = { ...(win[section] || {}) };

  if (sameAsFactory(section, spec, value)) delete bucket[key];
  else bucket[key] = value;

  if (Object.keys(bucket).length > 0) win[section] = bucket;
  else delete win[section];

  if (Object.keys(win).length > 0) next[windowId] = win;
  else delete next[windowId];

  return next;
}

/** Drop every override for one window, restoring its factory defaults. */
export function resetAnalysisWindow(stored: AnalysisOverrides | null | undefined, windowId: string) {
  const next = sanitizeAnalysisOverrides(stored);
  delete next[windowId];
  return next;
}

/**
 * Drop every override for the windows the registry declares. Entries for
 * windows it does not declare stay: this release cannot show them, so it has
 * no reset of its own to apply to them.
 */
export function resetAllAnalysisWindows(stored?: AnalysisOverrides | null) {
  return undeclaredWindows(stored);
}

/** True when the window has at least one stored override. */
export function isAnalysisWindowOverridden(stored: AnalysisOverrides | null | undefined, windowId: string) {
  return Object.keys(sanitizeAnalysisOverrides(stored)[windowId] || {}).length > 0;
}

/** True when any window the registry declares has a stored override. */
export function hasAnalysisOverrides(stored?: AnalysisOverrides | null) {
  return Object.keys(sanitizeAnalysisOverrides(stored))
    .some(windowId => Object.hasOwn(ANALYSIS_DEFAULTS, windowId));
}
