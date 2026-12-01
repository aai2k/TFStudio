// The curves of the Plot Engine: each curve's x and y read along its sweep, family by family, from
// the backend. T, R and A, the phase and its derivatives, Psi and Delta, and the merit function
// are read at the sweep's points (pointValues.js); a curve that has no value along its sweep, the
// merit function along wavelength or angle, says why by the key of the window's text.

import { curveSweep, normalizeCurve, parseAxisVar, quantityFamily } from '../../../../utils/physics/plotQuantities.js';
import { plotMeritError, quantityRequest, readPoints, valueOf } from '../../../../utils/physics/plotQuantities/pointValues.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { Curve, Axis } from './curveEdits.js';
import type { CurveResult } from './curveResults.js';
type Sweep = { kind: string; token: string; values: number[] };
type Run = (operation: string, payload: object) => Promise<unknown>;
type EvaluatedCurve = Curve & { meritEnv?: string };

// A curve that cannot be drawn, with the t.plotEngine key that says why.
class CurveError extends Error {
    errorKey: string;
    constructor(errorKey: string) {
        super(errorKey);
        this.errorKey = errorKey;
    }
}

// The points of a sweep, each with the wavelength, the angle and the layer thicknesses it is read at.
function pointsOf(curve: Curve, sweep: Sweep) {
    if (sweep.kind === 'lambda') return sweep.values.map(lambda => ({ lambda, theta: curve.aoiFixed_deg }));
    if (sweep.kind === 'aoi') return sweep.values.map(theta => ({ lambda: curve.lambdaFixed_nm, theta }));
    const { layer } = parseAxisVar(sweep.token);
    return sweep.values.map(value => ({
        lambda: curve.lambdaFixed_nm, theta: curve.aoiFixed_deg, thk: { [layer!]: value },
    }));
}

// A reader of a curve's axes: given an axis, its values along the sweep. Two axes of one family,
// side and polarization share one request.
function axisReader(curve: EvaluatedCurve, design: SavedDesign, sweep: Sweep, run: Run) {
    const asked = new Map<string, Promise<unknown[]>>();
    return async (axis: Axis) => {
        const family = quantityFamily(axis.quantity);
        if (family === 'sweep') return sweep.values;
        if (family === 'merit') {
            if (sweep.kind !== 'thk') throw new CurveError('errMfSweep');
            const error = plotMeritError(design, curve.meritEnv ?? curve.env ?? undefined);
            if (error) throw new CurveError(error);
        }
        const request = quantityRequest(axis);
        const key = JSON.stringify(request);
        const environment = family === 'merit' ? curve.meritEnv ?? curve.env : curve.env;
        if (!asked.has(key)) asked.set(key, readPoints(run, design, pointsOf(curve, sweep), request, environment));
        return (await asked.get(key)!).map(value => valueOf(axis.quantity, value));
    };
}

async function computeCurve(curve: EvaluatedCurve, design: SavedDesign, run: Run) {
    const current = normalizeCurve(curve);
    const sweep = curveSweep(current);
    if (!sweep) return { x: [], y: [] };
    try {
        const read = axisReader(current, design, sweep, run);
        const [x, y] = await Promise.all([read(current.x), read(current.y)]);
        return { x, y };
    } catch (error) {
        if (error instanceof CurveError) return { x: [], y: [], errorKey: error.errorKey };
        throw error;
    }
}

/**
 * Each visible curve's { x, y } for `design`, by curve id; `run(operation, payload)` asks the
 * backend. A curve that cannot be computed is drawn empty, with `errorKey` where the window has
 * words for why.
 */
export async function computeCurveResults(curves: EvaluatedCurve[], design: SavedDesign, run: Run) {
    const out: Record<string, CurveResult> = {};
    await Promise.all(curves.filter(curve => curve.visible).map(async (curve) => {
        try {
            out[curve.id] = await computeCurve(curve, design, run);
        } catch (error) {
            console.error('PlotEngine curve error:', curve.id, error);
            out[curve.id] = { x: [], y: [] };
        }
    }));
    return out;
}
