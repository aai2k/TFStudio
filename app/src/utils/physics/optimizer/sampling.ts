/**
 * Operand → sample-wavelength derivation + material presampling.
 *
 * This is the
 * SINGLE SOURCE OF TRUTH for the λ grid an operand evaluates on — shared
 * byte-for-byte by the optimizer core (evalOperand) and the Web Worker
 * pre-sampler. The arithmetic must stay bit-identical; see the
 * inline notes. Depends only on operand-model predicates.
 */

import {
    isDmfs, isBlank, isManufacturability, isMath, isRangeTarget, isConstant,
    isIntegral, isColor, isArgwave, isMinmax, isGroupDelayFlat, isMeasuredCurve, isPPEF,
    bandSampleCount, bandFlagCount, isBandGridRow, logOperand,
} from './operandModel.js';
import { extremumBaseLambdas } from './extremumGrid.js';
type Operand = { type: string; enabled?: boolean; flag?: number | null; lambdaStart?: number; lambdaEnd?: number; baseType?: string; refId?: string | null; sampleLambdas?: number[]; rampPoints?: number; bandPoints?: number; [key: string]: unknown };

export function isRangeAvg(type: string) { return type === 'TAV' || type === 'RAV' || type === 'AAV'; }
// All range-sampled operands. Band averages, integrals, range targets and
// flatness rows sample a uniform N-point grid over [λStart, λEnd]; minmax and
// argwave rows start from a grid of their own (extremumBaseLambdas) and refine
// between its samples. The worker pre-sampler computes materials' n,k on the
// union of these grids. Inequality operands defer to their baseType (see
// operandSampleLambdas).
const BAND_SAMPLED = [isRangeAvg, isRangeTarget, isIntegral, isColor, isMinmax, isArgwave, isGroupDelayFlat];
export function isBandSampled(type: string) {
    return BAND_SAMPLED.some(test => test(type));
}
// The channel ('T' | 'R' | 'A') a spectral row reads: its first letter, except
// for the dB and density rows, which name it in their type list (ODMN reads T).
export function charOf(type: string) { return logOperand(type)?.channel ?? type[0]; }

// Band operands whose default grid is bandSampleCount: averages, integrals,
// range targets and group-delay flatness. The extremum operands (argwave,
// worst-case min/max) search on their own grid (extremumGrid.js).
export function hasBandDensityGrid(type: string) {
    return isBandGridRow(type);
}

// The operand field that carries its own sample count: rampPoints for a range
// target, bandPoints for every other band operand.
export function sampleCountField(type: string) {
    return isRangeTarget(type) ? 'rampPoints' : 'bandPoints';
}

// The sample count the operand carries in that field (≥2, rounded), or null
// when it carries none and the default grid applies.
export function sampleCountOverride(op: Operand) {
    const v = op[sampleCountField(op.type)];
    return Number.isFinite(v) && v! >= 2 ? Math.round(v!) : null;
}

// The weights every band operand sums its samples with.
export { bandQuadratureWeights } from './bandQuadrature.js';

// A band row's sample count: the count it carries, or the default grid, and
// never fewer than its flag asks for.
export function bandRowCount(op: Operand) {
    const own = sampleCountOverride(op);
    return own == null ? bandSampleCount(op) : Math.max(own, bandFlagCount(op));
}

// Continuous per-λ target line (TGT/RGT/AGT). Density-based default
// (~AVG_STEP_NM, same grid as band averages) so a steep ramp / structured
// spectral target is sampled finely enough that the RMS deviation is accurate.
// `op.rampPoints` (if ≥2) still overrides for a
// hand-tuned density, though never coarser than the row's flag asks.
function _rangeTargetLambdas(op: Operand, range: number) {
    const n = bandRowCount(op);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
        const f = i / (n - 1);
        out[i] = op.lambdaStart! + range * f;
    }
    return endsOnBandEnd(op, out);
}

// The last sample of a band grid set to the band's end itself. The grid's
// arithmetic can land one unit in the last place off it: for a band average,
// integral or flatness row depending on the sample count, for a range target
// on a band that spans an octave or more. A band ending on the last wavelength
// a material covers would then read outside its data, at some Steps only.
function endsOnBandEnd(op: Operand, out: number[]) {
    if (Number.isFinite(op.lambdaStart) && Number.isFinite(op.lambdaEnd)) out[out.length - 1] = op.lambdaEnd!;
    return out;
}

// Band averages, integrals and flatness rows on a uniform N-point grid:
// AVG_STEP_NM when no design is at hand; a run and the merit table set
// bandPoints from the design's fringe spacing (evalCore/fringeSampling.js).
// bandPoints is NOT stamped on operands by makeOperand, so a default change here
// reaches every operand on disk. A user can override it per operand, though
// never coarser than the row's flag asks.
function _bandLambdas(op: Operand, range: number) {
    const n = bandRowCount(op);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
        out[i] = op.lambdaStart! + (range * i) / (n - 1);
    }
    return endsOnBandEnd(op, out);
}

// ── Centralized operand → sample-wavelength derivation ────────────────────────
//
// SINGLE SOURCE OF TRUTH for "which λ does this operand evaluate at". Used by
// evalOperand below AND by the Web Worker pre-sampler (Refinement). These two
// MUST be byte-identical: the worker ships a table-lookup
// getNK keyed by exactly these λ floats, so the optimizer (running in the
// worker) must request exactly these λ. The arithmetic here REPRODUCES
// evalOperand's expressions EXACTLY (`range*f` for ramp, `(range*i)/(n-1)` for
// avg) — do not "simplify" it; bit-identical IEEE-754 floats are the contract.
// Math operands reference other rows by id, so they contribute no λ of their
// own and requiredLambdas picks up the referenced rows naturally. Legacy shim:
// an OPGT/OPLT written before refId carries `baseType` and forwards to it.
function mathSampleLambdas(op: Operand): (number | undefined)[] {
    if ((op.type === 'OPGT' || op.type === 'OPLT') && op.baseType && !op.refId) {
        return operandSampleLambdas({ ...op, type: op.baseType });
    }
    return [];
}

// Rows that sample no wavelength of their own: DMFS / BLNK are inert, the
// manufacturability rows act on layer thicknesses, a constant is a plain
// number, and a PPEF row reads at its curve block's points, which the block
// brings.
const NO_OWN_LAMBDAS = [isDmfs, isBlank, isManufacturability, isConstant, isPPEF];
export function samplesNoWavelength(type: string) {
    return NO_OWN_LAMBDAS.some(test => test(type));
}

export function operandSampleLambdas(op: Operand): (number | undefined)[] {
    if (samplesNoWavelength(op.type)) return [];
    // Math operands reference other rows by id; the referenced operands carry
    // their own λ grid, so math operands contribute zero λs themselves and
    // requiredLambdas() picks up the referenced operands' λs naturally.
    // (Legacy shim: an old OPGT/OPLT with `op.baseType` set forwards to the
    // baseType operand for backward compat with files written by the
    // pre-refId build.)
    if (isMath(op.type)) return mathSampleLambdas(op);
    // A measured block owns its grid as persisted data. Do not derive or
    // resample it here: this exact array is shared by direct evaluation and the
    // worker material pre-sampler, and is expanded point-for-point at run time.
    if (isMeasuredCurve(op.type)) {
        return Array.isArray(op.sampleLambdas) ? op.sampleLambdas.slice() : [];
    }
    if (isBandSampled(op.type)) return bandSampledLambdas(op);
    return [op.lambdaStart];
}

// A band-extremum row starts its search from its own grid, or from the count
// a run fixed on it; the search adds the wavelengths it refines at
// (evalCore/bandExtremum.js).
function bandSampledLambdas(op: Operand) {
    if (isArgwave(op.type) || isMinmax(op.type)) return extremumBaseLambdas(op as Operand & { lambdaStart: number; lambdaEnd: number }, sampleCountOverride(op));
    const range = op.lambdaEnd! - op.lambdaStart!;
    return isRangeTarget(op.type) ? _rangeTargetLambdas(op, range) : _bandLambdas(op, range);
}

// Sorted unique union of every λ the enabled operands will sample. This is the
// exact grid the worker pre-samples each material on.
export function requiredLambdas(operands: readonly Operand[]) {
    const set = new Set<number | undefined>();
    for (const op of operands) {
        if (!op.enabled) continue;
        for (const lam of operandSampleLambdas(op)) set.add(lam);
    }
    return Array.from(set).sort((a, b) => a! - b!);
}
