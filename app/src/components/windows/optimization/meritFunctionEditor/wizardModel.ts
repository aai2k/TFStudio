type Params = Record<string, unknown>;
type CatalogParams = Parameters<typeof customTargetStatement>[0];
type Row = { type?: string | null; [key: string]: unknown };
import {
    FILTER_TYPES, convertCustomTargetValue, customTargetStatement, customTargetWritesPoints,
    defaultFilterParams, isBlank, isConstant, isDmfs, isManufacturability,
} from '../../../../utils/physics/optimizer.js';
import { environmentsOf, hasEnvironments } from '../../../../utils/environments/environments.js';

// Field keys the wizard shows side by side on one row, and the locale key of
// that row's label.
const PAIRS: [string, string, string][] = [
    ['lamStart', 'lamEnd', 'lam'],
    ['stopStart', 'stopEnd', 'stop'],
    ['passStart', 'passEnd', 'pass'],
    ['lowStopStart', 'lowStopEnd', 'lowStop'],
    ['highStopStart', 'highStopEnd', 'highStop'],
    ['lowPassStart', 'lowPassEnd', 'lowPass'],
    ['highPassStart', 'highPassEnd', 'highPass'],
    ['rsPct', 'rpPct', 'rsRp'],
    ['tStart', 'tEnd', 'tRange'],
];

// Fields a curve type shows in the Angle and target box instead of the Preset
// box: the angle and polarization a target derived from a gain is put on the
// design at, and the values the filter is specified by. A curve type has no
// angle settings of its own, so that box has the room.
const ANGLE_BOX_FIELDS = ['curveAoi', 'curvePol', 'insertionLossDb', 'ppefDb'];

// The custom target's channel, unit, comparison and value read as one
// statement: T in dB ≥ −0.5.
const STATEMENT = ['channel', 'unit', 'cmp', 'valuePct'];

function rowFor(key: string, keys: string[]) {
    if (key === STATEMENT[0] && STATEMENT.every(k => keys.includes(k))) {
        return { kind: 'statement', label: 'statement', keys: STATEMENT };
    }
    const pair = PAIRS.find(([start, end]) => start === key && keys.includes(end));
    if (pair) return { kind: 'pair', label: pair[2], keys: [pair[0], pair[1]] };
    return { kind: 'single', label: key, keys: [key] };
}

/**
 * The rows a box shows for a filter type, the Preset box's by default and the
 * Angle and target box's with `box` 'angle'. Each row is one label and the
 * fields it holds, in the type's own field order except that the λ range
 * always comes first, so every type reads the same way. A field whose
 * `visible` rules it out for the current parameters is left out.
 */
export function fieldRows(typeId: string, params: Params = {}, box = 'preset') {
    const def = FILTER_TYPES[typeId];
    if (!def) return [];
    const all = { ...defaultFilterParams(typeId), ...params };
    const inBox = (key: string) => ANGLE_BOX_FIELDS.includes(key) === (box === 'angle');
    const keys = def.fields.filter(field => !field.visible || field.visible(all as CatalogParams))
        .map(field => field.key).filter(inBox);
    const rows = [];
    const placed = new Set<string>();
    for (const key of keys) {
        if (placed.has(key)) continue;
        const row = rowFor(key, keys);
        row.keys.forEach(k => placed.add(k));
        rows.push(row);
    }
    const lam = rows.findIndex(row => row.label === 'lam');
    if (lam > 0) rows.unshift(...rows.splice(lam, 1));
    return rows;
}

/** Field definition for `key` within a filter type. */
export function fieldDef(typeId: string, key: string) {
    return FILTER_TYPES[typeId]?.fields.find(field => field.key === key) || null;
}

/**
 * What one field shows for the current parameters: its value, the options a
 * select offers and the bounds of a number. A select whose stored value the
 * other fields rule out shows the first value it still offers, which is also
 * what Generate writes.
 */
export function fieldView(typeId: string, key: string, params: Params) {
    const def = fieldDef(typeId, key);
    if (!def) return null;
    const all = { ...defaultFilterParams(typeId), ...params };
    const allowed = def.available ? def.available(all as CatalogParams) : null;
    const options = allowed ? def.options!.filter(option => allowed.includes(option.value)) : def.options;
    const stored = all[key];
    const value = allowed && !allowed.includes(stored as string) ? allowed[0] : stored;
    const bounds = def.boundsFor ? def.boundsFor(all as CatalogParams)! : def;
    return { def, value, options, min: bounds.min, max: bounds.max, step: bounds.step ?? 1 };
}

/**
 * The parameters after one field changes. A Custom Target whose unit changes,
 * by choice or because the channel no longer takes it, has its value moved to
 * the new unit at the same level of T or R, so 80 % becomes −0.97 dB.
 */
export function paramsWithChange(typeId: string, params: Params, key: string, value: unknown) {
    const next = { ...params, [key]: value };
    if (!fieldDef(typeId, 'unit')) return next;
    const all = { ...defaultFilterParams(typeId), ...params };
    const before = customTargetStatement(all as CatalogParams).unit;
    const after = customTargetStatement({ ...all, [key]: value } as CatalogParams).unit;
    if (before !== after) next.valuePct = convertCustomTargetValue(all.valuePct as number, before, after);
    return next;
}

/**
 * What the form changes to on a switch of type: the type's default values, and
 * the layer maximum turned off on entering a type that starts without one (gain
 * flattening, `noLayerMax`) and back on on leaving it. Between other types the
 * limits stay as the user set them.
 */
export function typeSwitch(fromId: string, toId: string) {
    const switched = { typeId: toId, params: defaultFilterParams(toId) };
    const noMax = (id: string) => !!FILTER_TYPES[id]?.noLayerMax;
    return noMax(fromId) === noMax(toId) ? switched : { ...switched, maxEnabled: !noMax(toId) };
}

/** Whether the type writes point rows on the wavelength step whatever the target mode. */
export function writesPointsOnly(typeId: string, params: Params) {
    if (!fieldDef(typeId, 'unit')) return false;
    return customTargetWritesPoints({ ...defaultFilterParams(typeId), ...params } as CatalogParams);
}

/** Whether the type reads a curve, whose own angle and polarization its rows take. */
export function takesCurve(typeId: string) {
    return !!FILTER_TYPES[typeId]?.curve;
}

/** Whether the type writes colour rows from the targets its editor holds. */
export function takesColorTargets(typeId: string) {
    return !!FILTER_TYPES[typeId]?.colorTargets;
}

/** Whether the type sets polarization itself, so the Pol control is not shown. */
export function polIsFixed(typeId: string) {
    return !!FILTER_TYPES[typeId]?.fixedPol;
}

/** Whether the type offers continuous or discrete spectral targets. */
export function hasTargetMode(typeId: string) {
    return !!FILTER_TYPES[typeId]?.supportsTargetMode;
}

/**
 * What a generated block amounts to: the number of operand rows and the
 * operand types they use, in order of first appearance. The DMFS header row
 * is not counted.
 */
export function blockSummary(block: Row[]) {
    const rows = block.filter(op => !isDmfs(op.type));
    const types: (string | null | undefined)[] = [];
    for (const op of rows) if (!types.includes(op.type)) types.push(op.type);
    return { count: rows.length, types };
}

// A row the wizard scores in its one environment: one the merit scores, other
// than a thickness or force limit, which holds the recipe in every
// environment.
const scoredInOne = (op: Row) => !isDmfs(op.type) && !isBlank(op.type) && !isConstant(op.type) && !isManufacturability(op.type);

/**
 * The generated block with its rows scored in environment `env` alone, or as
 * it is, every row scored in every environment, for `env` null. The header,
 * a comment and the thickness limits stay with every environment.
 */
export function blockInEnvironment<T extends Row>(block: T[], env: string | null) {
    if (env == null) return block;
    return block.map(op => (scoredInOne(op) ? { ...op, env } : op));
}

/**
 * The environment the wizard's Env field holds, out of `design`'s: null for
 * All, which an id the design no longer has, or a design with one
 * environment, also reads as.
 */
export function wizardEnvironment(design: object | null | undefined, env: string | null) {
    return hasEnvironments(design) && environmentsOf(design).some(entry => entry.id === env) ? env : null;
}

/**
 * Short text for the collapsed header: type name, λ range, angle, or for the
 * Color preset, whose targets carry their own angles, the illuminant and
 * observer (`light`). `units` is t.units.
 */
export function wizardSummary({ typeLabel, params, aoi, aoiEnd, units, light }: { typeLabel: string; params: Params; aoi: number; aoiEnd: number | null; units: { nm: string }; light?: string | null }) {
    if (light) return `${typeLabel} · ${light}`;
    const parts = [typeLabel];
    if (params.lamStart != null && params.lamEnd != null) parts.push(`${params.lamStart}–${params.lamEnd} ${units.nm}`);
    parts.push(aoi === aoiEnd ? `${aoi}°` : `${aoi}–${aoiEnd}°`);
    return parts.join(' · ');
}
