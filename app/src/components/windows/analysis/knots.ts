/**
 * Table knots in an analysis plot: what the curve does there. Shared by the
 * Group Delay / GDD window and the Material Dispersion window, which draw the
 * same phase derivatives off a stack and off one material.
 *
 * A tabulated material is piecewise, so an order high enough to see the seam
 * jumps at every knot of every table in the stack. PCHIP is C1, so GDD and TOD
 * jump; a linearly read table is C0, so GD jumps as well. The backend puts a
 * sample on each knot and reads the two one-sided values there; this module
 * draws them.
 *
 * The curve is never cut at a knot. A jump is drawn as a step: both one-sided
 * values at the knot wavelength, joined by the vertical between them, which is
 * what the function does and what Essential Macleod plots for the same design.
 * A gap means something else entirely, that there is no value at all, and stays
 * reserved for a wavelength the evaluator refuses.
 */

/**
 * The pair of one-sided values to draw at each sampled knot, by grid index.
 *
 * An order at or below the continuity of the stack's materials does not jump at
 * a knot at all, so it gets no steps: under PCHIP the GD difference across a
 * node is roundoff, and drawing a step for it would put two coincident points
 * in the curve for nothing.
 */
export function knotSteps(knotSamples: readonly ({ index: number } & Record<string, number | readonly (number | null)[] | undefined>)[] | null | undefined, key: string | undefined, { order, continuousOrder = 3 }: { order?: number; continuousOrder?: number } = {}) {
    const sides = new Map<number, readonly number[]>();
    if (order !== undefined && order <= continuousOrder) return sides;
    for (const sample of knotSamples || []) {
        // Phase has no knot quantity, equivalent to looking up the absent "undefined" key.
        const pair = sample[String(key)];
        if (!Array.isArray(pair) || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1])) continue;
        sides.set(sample.index, pair);
    }
    return sides;
}

/**
 * The curve with a step at each knot: the midpoint the grid sample carries is
 * replaced by the two one-sided values at that wavelength, so each branch runs
 * up to the discontinuity and the vertical between them is drawn.
 */
export function stepAtKnots(lambda: number[], values: number[], sides: Map<number, readonly number[]>) {
    if (!sides.size) return { lambda, y: values };
    const steppedLambda = [];
    const y = [];
    for (let index = 0; index < lambda.length; index++) {
        const pair = sides.get(index);
        if (pair) {
            steppedLambda.push(lambda[index]!, lambda[index]!);
            y.push(pair[0]!, pair[1]!);
        } else {
            steppedLambda.push(lambda[index]!);
            y.push(values[index]!);
        }
    }
    return { lambda: steppedLambda, y };
}
