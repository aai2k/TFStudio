/**
 * Whether a merit row reads the spectrum (R, T or A), and at which angle: the part of
 * evalCore/operands/index.js `operandSpectrumReads` the interface needs. The wavelengths a
 * row reads at are worked out in Rust.
 */

import {
    isDmfs, isBlank, isTotalThickness, isStress, isConstraint, isMath, isConstant, isEllipsometry,
    isGroupDelayFlat, isPhaseShift, isGroupDelay, isEField, isPPEF, isArgwave, isMeasuredCurve,
    isEllipsometricMeasuredCurve, isKnownOperandType, measuredCurveChannel,
} from './operandModel.js';

// Rows that read nothing through R, T or A: phase, ellipsometry, fields, thickness rows, math,
// constants and comments, and the PPEF row, which reads at its own curve block's points.
const READS_NO_SPECTRUM = [
    isDmfs, isBlank, isTotalThickness, isStress, isConstraint, isMath, isConstant,
    isEllipsometry, isGroupDelayFlat, isPhaseShift, isGroupDelay, isEField, isPPEF,
];

/**
 * `{ aoi }`, the cone axis (deg) of a row that reads R, T or A, or null for a row that reads
 * neither (phase, ellipsometry, fields, thickness rows, math, constants, comments).
 */
export function operandSpectrumReads(op: { type: string; aoi?: number; [key: string]: unknown }) {
    if (!isKnownOperandType(op.type) || READS_NO_SPECTRUM.some(test => test(op.type))) return null;
    if (isArgwave(op.type)) return { aoi: op.aoi };
    if (isMeasuredCurve(op.type)) {
        const channel = measuredCurveChannel(op);
        if (!channel || isEllipsometricMeasuredCurve(op)) return null;
        return { aoi: op.aoi ?? 0 };
    }
    return { aoi: op.aoi };
}
