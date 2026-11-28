/**
 * The measured-curve merit block: building one, and expanding it for a run.
 *
 * A measured spectrum is one row in the merit table carrying a snapshot of the
 * sampled curve, and it evaluates directly as the RMS deviation from those
 * points. Least squares needs more than that: it wants one residual and one
 * Jacobian row per measured point, or the whole curve contributes a single
 * rank-one block and Gauss-Newton learns nothing about the fit. So the block is
 * expanded into ordinary single-wavelength operands at run launch. Both forms
 * score the same merit, which is what makes the two views interchangeable.
 *
 * A block holds one channel: R, T or A of a photometric measurement, or Ψ or
 * Δ of an ellipsometric one. A Δ block also records the sign convention its
 * points were written in, and both forms move them into the sign the point
 * evaluator returns before comparing.
 */

import {
    hasFreeLevel, isMath, isMeasuredCurve, makeOperand, measuredCurveChannel,
} from './operandModel.js';
import { isEllipsometricMeasuredCurve } from './measuredCurveType.js';
import { CALCULATED_DELTA_CONVENTION, convertDeltaConvention } from '../thinFilmMath.js';
import type { MeasuredOperand } from './measuredCurveType.js';

type Operand = MeasuredOperand & Record<string, unknown>;

/** Build the persisted one-row snapshot used to fit a known design to a curve. */
function makeMeasuredCurveOperand(overrides: Operand = {}) {
    const sampleLambdas = Array.isArray(overrides.sampleLambdas)
        ? overrides.sampleLambdas.slice()
        : [];
    const sampleTargets = Array.isArray(overrides.sampleTargets)
        ? overrides.sampleTargets.slice()
        : [];
    return makeOperand({
        type: 'MCURVE',
        target: 0,
        quantity: 'R',
        curveId: null,
        curveName: 'Measured curve',
        ...overrides,
        sampleLambdas,
        sampleTargets,
    });
}

// The conversion below allocates a copy of the whole snapshot, and the merit
// table asks for it on every evaluation of the block, so the result is held
// against the block it came from. A snapshot edit produces a new operand object
// and a new sampleTargets array, either of which retires the entry; the WeakMap
// lets a block that is deleted go with it.
const convertedDeltaTargets = new WeakMap<Operand, { from: number[] | null | undefined; convention: string; targets: number[] }>();

/**
 * The block's targets in the units the point evaluator compares against: a Δ
 * snapshot moved from the convention its file was written in into the one
 * computeEllipsometry returns. Every other channel is stored as evaluated.
 */
function measuredCurveEngineTargets(op: Operand) {
    if (op.quantity !== 'DEL') return op.sampleTargets;
    const convention = op.deltaConvention || 'azzam';
    const cached = convertedDeltaTargets.get(op);
    if (cached && cached.from === op.sampleTargets && cached.convention === convention) {
        return cached.targets;
    }
    const targets = convertDeltaConvention(
        op.sampleTargets!, convention, CALCULATED_DELTA_CONVENTION);
    convertedDeltaTargets.set(op, { from: op.sampleTargets, convention, targets });
    return targets;
}

function hasPairedSnapshot(op: Operand) {
    const lambdas = op.sampleLambdas;
    return Array.isArray(lambdas) && Array.isArray(op.sampleTargets)
        && lambdas.length > 0 && lambdas.length === op.sampleTargets.length;
}

// The side each point checks the design is evaluated from: the block's own,
// or for a Ψ or Δ block the front, the only side an ellipsometric target is
// scored on. A photometric block with no side is measured on whichever side
// the design evaluates, as the block itself is scored.
function pointSide(op: Operand) {
    if (op.side) return { measurementSide: op.side };
    return isEllipsometricMeasuredCurve(op) ? { measurementSide: 'front' } : {};
}

/**
 * Expand one valid measured snapshot into pointwise single-wavelength operands.
 * A block that is not valid, or is on a channel this build does not know, is
 * left whole, so its own evaluator reports why it cannot be scored. A block
 * with its level free is left whole too: its points share the level, so they
 * are not independent rows, and the block gives one residual per point itself
 * (residualRows.js).
 */
function expandMeasuredCurveOperand(op: Operand) {
    if (!isMeasuredCurve(op?.type) || hasFreeLevel(op)) return [op];
    const type = measuredCurveChannel(op);
    if (!type || !hasPairedSnapshot(op)) return [op];
    const lambdas = op.sampleLambdas!;
    const targets = measuredCurveEngineTargets(op)!;
    const pointWeight = op.weight! / lambdas.length;
    // A DEL row reads Δ in the sign it records, and these targets are in the
    // sign the point evaluator returns, so each Δ point records that one.
    const convention = type === 'DEL' ? { deltaConvention: CALCULATED_DELTA_CONVENTION } : {};
    return lambdas.map((lambda, index) => ({
        id: `${op.id}:${index}`,
        enabled: op.enabled !== false,
        type,
        lambdaStart: lambda,
        lambdaEnd: lambda,
        aoi: op.aoi ?? 0,
        pol: op.pol || 'avg',
        target: targets[index],
        targetEnd: null,
        weight: pointWeight,
        measuredCurveBlockId: op.id,
        measuredCurveId: op.curveId || null,
        ...convention,
        ...pointSide(op),
        // A block scored in one environment has its points scored there.
        ...(op.env != null ? { env: op.env } : {}),
    }));
}

// The ids of the rows a math row reads.
function readByMathRows(operands: Operand[]) {
    const ids = new Set<string | number>();
    for (const op of operands) {
        if (!isMath(op?.type)) continue;
        for (const id of [op.refId, op.refId1, op.refId2]) if (id) ids.add(id);
    }
    return ids;
}

/**
 * Expand every measured block while preserving all other operand identities.
 * A block a math row reads also keeps its own row, at weight 0, for the math
 * row to read: the points score the block, and the copy adds nothing to the
 * merit or to its weight sum.
 */
function expandMeasuredCurveOperands(operands: Operand[] | null | undefined) {
    if (!Array.isArray(operands)) return operands;
    let changed = false;
    let read: Set<string | number> | null = null;
    const output: Operand[] = [];
    for (const op of operands) {
        const expanded = expandMeasuredCurveOperand(op);
        if (expanded.length !== 1 || expanded[0] !== op) {
            changed = true;
            read ??= readByMathRows(operands);
            if (read.has(op.id!)) output.push({ ...op, weight: 0 });
        }
        // Not push(...expanded): spread as arguments, a block of more than about
        // 120,000 points overflows the call stack.
        for (const point of expanded) output.push(point);
    }
    return changed ? output : operands;
}

export {
    makeMeasuredCurveOperand, measuredCurveEngineTargets,
    expandMeasuredCurveOperand, expandMeasuredCurveOperands,
};
