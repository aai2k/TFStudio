// The surface sweep of the Plot Engine and of the windows that map a quantity over wavelength and
// angle of incidence: the quantity of the surface read at every point of its grid from the
// backend (pointValues.js), as the grid the chart and the table draw. A layer axis is the
// thickness of one layer of the swept side; the merit function has no wavelength or angle to
// read, so its axes are both layers.

import { evaluateOnAnalysisWorker } from '../useAnalysisEvaluation.js';
import { isLayerVar, parseAxisVar } from '../../../../utils/physics/plotQuantities.js';
import { axisValues } from '../../../../utils/physics/plotQuantities/surfaceSpec.js';
import { quantityRequest, readPoints, valueOf } from '../../../../utils/physics/plotQuantities/pointValues.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
export type SurfaceSpec = { z: string; polarization: string; surfaceMode: string; fixedLambda_nm: number; fixedAOI_deg: number; xVar: string; xFrom: number; xTo: number; xSteps: number; xStep?: number; yVar: string; yFrom: number; yTo: number; ySteps: number; yStep?: number; colorscale?: string; render?: string; env?: string | null };
export type SurfaceResult = { ok: boolean; x: number[]; y: number[]; z: number[][]; zKey?: string; nPoints?: number; error?: string; errorKey?: string; errorArgs?: unknown[]; env?: string | null };
type Design = SavedDesign;

// The point of the grid at (xValue, yValue): the fixed wavelength and angle, moved by the axes.
function pointAt(spec: SurfaceSpec, xValue: number, yValue: number) {
    const point: { lambda: number; theta: number; thk?: Record<number, number> } = { lambda: spec.fixedLambda_nm, theta: spec.fixedAOI_deg };
    for (const [token, value] of [[spec.xVar, xValue], [spec.yVar, yValue]] as [string, number][]) {
        const { kind, layer } = parseAxisVar(token);
        if (kind === 'lambda') point.lambda = value;
        else if (kind === 'aoi') point.theta = value;
        else point.thk = { ...point.thk, [layer!]: value };
    }
    return point;
}

const refused = (errorKey: string): SurfaceResult => ({ ok: false, errorKey, x: [], y: [], z: [] });

/**
 * Computes the surface `surfaceSpec` of `design` and reports it through `setSurfaceResult`; the
 * result is { ok, x, y, z, zKey, nPoints }, z[j][i] at (x[i], y[j]), or { ok: false, errorKey or
 * error } for a surface that cannot be computed. A sweep `isCurrent()` has let go of reports
 * nothing. A design with environments is computed as it stands.
 */
export async function runSurfaceSweep({ surfaceSpec, design, setSurfaceResult, setComputing, isCurrent = () => true }: { surfaceSpec: SurfaceSpec; design: Design; setSurfaceResult: (result: SurfaceResult) => void; setComputing: (value: boolean) => void; setProgress?: (value: null) => void; isCurrent?: () => boolean }) {
    const finish = (result: SurfaceResult) => {
        if (!isCurrent()) return;
        setSurfaceResult(result);
        setComputing(false);
    };
    const failed = (error: unknown) => finish({ ok: false, error: String((error as { message?: unknown } | null)?.message ?? error), x: [], y: [], z: [] });
    const isMerit = surfaceSpec.z === 'MF';
    if (isMerit && (!isLayerVar(surfaceSpec.xVar) || !isLayerVar(surfaceSpec.yVar))) {
        finish(refused('errMfAxes'));
        return;
    }
    if (isMerit && !(design.meritOperands || []).some(operand => operand && operand.enabled)) {
        finish(refused('errNoOperands'));
        return;
    }
    let x, y;
    try {
        x = axisValues(surfaceSpec.xFrom, surfaceSpec.xTo, surfaceSpec.xSteps, surfaceSpec.xStep);
        y = axisValues(surfaceSpec.yFrom, surfaceSpec.yTo, surfaceSpec.ySteps, surfaceSpec.yStep);
    } catch (error) {
        failed(error);
        return;
    }
    try {
        const points = y.flatMap(yValue => x.map(xValue => pointAt(surfaceSpec, xValue, yValue)));
        const axis = { quantity: surfaceSpec.z, polarization: surfaceSpec.polarization, side: surfaceSpec.surfaceMode };
        const raw = await readPoints(evaluateOnAnalysisWorker, design, points, quantityRequest(axis));
        const z = y.map((_, j) => x.map((__, i) => valueOf(surfaceSpec.z, raw[j * x.length + i])));
        finish({ ok: true, x, y, z, zKey: surfaceSpec.z, nPoints: x.length * y.length });
    } catch (error) {
        console.error('[Surface] the sweep failed:', error);
        failed(error);
    }
}
