/** Renderer-neutral visible line/marker geometry for optical merit targets. */
import {
    OPTICAL_TYPES, RANGE_TARGET_TYPES, isBandType,
    targetColor, targetDash, POINT_TARGET_HOVER_LIMIT,
} from './style.js';
import { buildTargetBands } from './bands.js';
import { PERCENT_LEVEL } from './levels.js';
import { isEllipsometricMeasuredCurve } from '../optimizer/measuredCurveType.js';
import type { TargetOperand } from './style.js';

type Names = { target: (type: string) => string; fitTarget: (name: string) => string; fitTargetUnnamed: string };
type Line = { opId: string | number | null | undefined; label: string; points: number[][]; color: string; dash: string; width: number };
type Marker = { opId: string | number | null | undefined; label: string; x: number | null | undefined; y: number; color: string; size: number; tooltip?: boolean };

// Display names come from `names`, t.legendNames. Without it a target goes by
// its operand code and a fit target by its curve's name.
const targetName = (type: string, names?: Names) => (names ? names.target(type) : type);
function fitTargetName(curveName: string | null | undefined, names?: Names) {
    if (!names) return curveName || '';
    return curveName ? names.fitTarget(curveName) : names.fitTargetUnnamed;
}

function bandGeometry(operand: TargetOperand, names?: Names) {
    const rangeTarget = RANGE_TARGET_TYPES.has(operand.type!);
    const start = PERCENT_LEVEL.toAxis(operand.target!, operand.type);
    const end = rangeTarget && operand.targetEnd != null ? PERCENT_LEVEL.toAxis(operand.targetEnd, operand.type) : start;
    // A ramp is sampled along its length because a line straight in the data is
    // a curve once the axis is logarithmic. A flat target is horizontal on
    // either axis, so its two ends describe it exactly, and a merit function
    // written per wavelength is thousands of flat targets.
    const count = operand.lambdaEnd === operand.lambdaStart ? 1 : (start === end ? 2 : 24);
    const points = Array.from({ length: count }, (_, index) => {
        const fraction = count === 1 ? 0 : index / (count - 1);
        return [
            operand.lambdaStart! + fraction * (operand.lambdaEnd! - operand.lambdaStart!),
            start + fraction * (end - start),
        ];
    });
    return {
        line: {
            opId: operand.id, label: targetName(operand.type!, names), points,
            color: targetColor(operand), dash: targetDash(operand), width: 2.5,
        },
        markers: [operand.lambdaStart, (operand.lambdaStart! + operand.lambdaEnd!) / 2, operand.lambdaEnd]
            .map((x, index) => ({
                opId: operand.id, label: targetName(operand.type!, names), x,
                y: index === 0 ? start : index === 1 ? (start + end) / 2 : end,
                color: targetColor(operand), size: 8,
            })),
    };
}

// Drawn points for a measured block. The snapshot can hold thousands, which is
// right for the fit and pointless for a line a few hundred pixels wide, so it is
// thinned to something the plot can draw without losing the shape. It carries no
// opId: the points are a measurement, and dragging them would claim a reading
// nobody took.
const MEASURED_LINE_POINTS = 400;

function measuredGeometry(operand: TargetOperand, names?: Names): Line | null {
    const lambdas = operand.sampleLambdas;
    const targets = operand.sampleTargets;
    if (!Array.isArray(lambdas) || !Array.isArray(targets) || !lambdas.length) return null;
    const count = Math.min(lambdas.length, targets.length);
    const stride = Math.max(1, Math.ceil(count / MEASURED_LINE_POINTS));
    const toAxis = (target: number) => PERCENT_LEVEL.toAxis(target, operand.quantity);
    const points = [];
    for (let index = 0; index < count; index += stride) {
        points.push([lambdas[index]!, toAxis(targets[index]!)]);
    }
    const last = count - 1;
    if (points.length && points[points.length - 1]![0] !== lambdas[last]) {
        points.push([lambdas[last]!, toAxis(targets[last]!)]);
    }
    return {
        opId: null,
        label: fitTargetName(operand.curveName, names),
        points,
        color: targetColor(operand),
        dash: targetDash(operand),
        width: 2,
    };
}

// A measured block carries a snapshot of the curve it was fitted to, and is
// drawn from that snapshot when the curve itself is not on the plot: a merit
// function loaded from a preset carries the block but not the curve. When the
// curve IS on the plot, `drawnCurveIds` names it and the block is skipped, or
// the same measurement would be drawn twice, once as itself and once as a
// nameless target line at identical values. A Ψ/Δ block belongs to the
// Ellipsometry plot; in percent it means nothing.
function measuredToDraw(operand: TargetOperand, drawnCurveIds?: Set<string | null | undefined>) {
    return !isEllipsometricMeasuredCurve(operand as unknown as Parameters<typeof isEllipsometricMeasuredCurve>[0]) && !drawnCurveIds?.has(operand.curveId);
}

// Which of the three shapes a target takes, or null when it is not drawn.
function targetShape(operand: TargetOperand, drawnCurveIds?: Set<string | null | undefined>) {
    if (!operand.enabled) return null;
    if (operand.type === 'MCURVE') return measuredToDraw(operand, drawnCurveIds) ? 'measured' : null;
    if (!OPTICAL_TYPES.has(operand.type!)) return null;
    return isBandType(operand.type!) ? 'bands' : 'points';
}

// Sort the enabled operands into the three shapes a target can take.
function classifyTargets(operands: TargetOperand[] | null | undefined, drawnCurveIds?: Set<string | null | undefined>) {
    const shapes: Record<'measured' | 'bands' | 'points', TargetOperand[]> = { measured: [], bands: [], points: [] };
    for (const operand of operands || []) {
        const shape = targetShape(operand, drawnCurveIds);
        if (shape) shapes[shape].push(operand);
    }
    return shapes;
}

export function buildTargetGeometry(operands: TargetOperand[] | null | undefined, { drawnCurveIds, names }: { drawnCurveIds?: Set<string | null | undefined>; names?: Names } = {}) {
    const { measured, bands, points: pointOperands } = classifyTargets(operands, drawnCurveIds);
    const lines: Line[] = measured.map(operand => measuredGeometry(operand, names)).filter((line): line is Line => Boolean(line));
    const markers: Marker[] = [];
    for (const operand of bands) {
        const band = bandGeometry(operand, names);
        lines.push(band.line);
        markers.push(...band.markers);
    }
    const pointTooltips = pointOperands.length <= POINT_TARGET_HOVER_LIMIT;
    markers.push(...pointOperands.map(operand => ({
        opId: operand.id,
        label: targetName(operand.type!, names),
        x: operand.lambdaStart,
        y: PERCENT_LEVEL.toAxis(operand.target!, operand.type),
        color: targetColor(operand),
        size: pointTooltips ? 10 : 7,
        tooltip: pointTooltips,
    })));
    return { lines, markers, bands: buildTargetBands(operands) };
}
