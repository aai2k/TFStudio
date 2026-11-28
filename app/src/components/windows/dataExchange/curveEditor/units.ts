/**
 * What a curve editor column holds and in what unit, and the conversion to
 * what a design stores.
 *
 * A design stores wavelength in nm, T, R and A as a fraction of 1, and Ψ and Δ
 * in degrees. A column's unit says what its typed numbers are: choosing a unit
 * declares them, as the importers' Y scale does, and does not rescale them.
 *
 *   %         percent, 0-100
 *   fraction  0-1
 *   dB        10·log10 C, a loss reading negative (Macleod, Thin-Film Optical
 *             Filters 5th ed., §8.2.1)
 *   loss      the same dB as a loss, −10·log10 C, positive: an insertion loss
 *             or attenuation for T and a return loss for R, the way a
 *             specification or a customer's file writes them
 *   OD        optical density, -log10 T, for transmittance only (Ch. 5); the
 *             importers read it as absorbance
 *   deg       degrees, for Ψ and Δ
 *   rel       a relative weight, for an Integral Values source or detector,
 *             or a relative spectral intensity, for a Pulse Analysis spectrum
 *   gain      an amplifier gain in dB, for the gain flattening wizard, kept
 *             as typed: a gain is not a transmittance and has no fraction
 *   rad       a spectral phase in radians, for a Pulse Analysis spectrum
 *
 * dB and density use the merit function's own readings (logReadings.js), so a
 * value typed here means what the same number means in a dB or OD merit row.
 */
import { fractionFromLog, logValue } from '../../../../utils/physics/optimizer.js';
import { X_UNITS } from '../../../../utils/io/spectrumTable.js';

/** The value quantities each kind of curve offers, the first being the default. */
export const KIND_QUANTITIES = {
    spectrum: ['T', 'R', 'A'],
    ellipsometry: ['PSI', 'DEL'],
    weight: ['W'],
    gain: ['G'],
    // A pulse spectrum: its intensity, then its phase, which may be left empty.
    pulse: ['I', 'PHI'],
};

/** The wavelength units, the ones the two importers read. */
export const X_UNIT_IDS = [X_UNITS.NM, X_UNITS.UM, X_UNITS.CM1, X_UNITS.EV];

const QUANTITY_UNITS: Record<string, string[]> = {
    T: ['%', 'fraction', 'dB', 'loss', 'OD'],
    R: ['%', 'fraction', 'dB', 'loss'],
    A: ['%', 'fraction', 'dB'],
    PSI: ['deg'],
    DEL: ['deg'],
    W: ['rel'],
    G: ['gain'],
    I: ['rel'],
    PHI: ['rad'],
};

/** The units a quantity can be typed in, the first being the default. */
export function unitsFor(quantity: string) {
    return QUANTITY_UNITS[quantity] || [];
}

/** The unit a column keeps when its quantity changes: its own if allowed. */
export function unitForQuantity(quantity: string, unit: string) {
    const units = unitsFor(quantity);
    return units.includes(unit) ? unit : units[0];
}

const identity = (value: number) => value;

const TO_STORED: Record<string, (value: number) => number> = {
    '%': value => value / 100,
    fraction: identity,
    dB: value => fractionFromLog('dB', value),
    loss: value => fractionFromLog('dB', -value),
    OD: value => fractionFromLog('OD', value),
    deg: identity,
    rel: identity,
    gain: identity,
    rad: identity,
};

const FROM_STORED: Record<string, (value: number) => number> = {
    '%': value => value * 100,
    fraction: identity,
    dB: value => logValue('dB', value),
    loss: value => -logValue('dB', value),
    OD: value => logValue('OD', value),
    deg: identity,
    rel: identity,
    gain: identity,
    rad: identity,
};

// The units a curve keeps a note of after Apply. The design stores T, R and A
// as a fraction, and a fraction converted from dB, a loss or OD carries no
// trace of it, so the curve holds the unit as `yTypedUnit` and Edit opens it
// in that unit again. Percent has `yWasPercent`, which the importers set too.
const REMEMBERED_UNITS = ['dB', 'loss', 'OD'];

/** What a curve typed in `unit` carries to remember it: { yTypedUnit }, or nothing. */
export function typedUnitField(unit: string) {
    return REMEMBERED_UNITS.includes(unit) ? { yTypedUnit: unit } : {};
}

/**
 * The unit a curve on the design was typed in, dB, a loss or OD, while its
 * quantity still takes that unit; null for a curve typed in % or 0-1 or read
 * by an importer. A T curve typed in OD and retyped R on its card has no density to
 * open in, and opens as a fraction.
 */
export function curveTypedUnit(curve: { yTypedUnit?: string; quantity: string } | null | undefined) {
    const unit = curve?.yTypedUnit;
    return unit !== undefined && REMEMBERED_UNITS.includes(unit) && unitsFor(curve!.quantity).includes(unit) ? unit : null;
}

/** A typed value as the design stores it. */
export function toStored(value: number, unit: string) {
    return Number.isFinite(value) ? (TO_STORED[unit] || identity)(value) : NaN;
}

/** A stored value in a column's unit. */
export function fromStored(value: number, unit: string) {
    return Number.isFinite(value) ? (FROM_STORED[unit] || identity)(value) : NaN;
}

const PHOTOMETRIC = new Set(['T', 'R', 'A']);

/**
 * Why a typed value lies outside its quantity's physical range, or null.
 * T, R and A cannot leave 0-100 %, Ψ, an arctangent of a ratio of
 * magnitudes, cannot leave 0-90°, and a spectral intensity cannot go below
 * zero. Δ and a spectral phase are angles and have no range to leave.
 *   'above'  T, R or A above 100 %
 *   'below'  T, R or A, or an intensity, below 0
 *   'psi'    Ψ outside 0-90°
 */
export function valueProblem(quantity: string, unit: string, value: number) {
    if (!Number.isFinite(value)) return null;
    if (quantity === 'I') return value < 0 ? 'below' : null;
    if (PHOTOMETRIC.has(quantity)) {
        const fraction = toStored(value, unit);
        if (fraction > 1) return 'above';
        return fraction < 0 ? 'below' : null;
    }
    return quantity === 'PSI' && (value < 0 || value > 90) ? 'psi' : null;
}

/** A wavelength, wavenumber or photon energy at or below zero has no light. */
export function xProblem(value: number) {
    return Number.isFinite(value) && value <= 0 ? 'x' : null;
}
