/**
 * The values a Plot Engine curve or surface reads at points of a sweep, from the backend's
 * `plotPoints` analysis: each point is a wavelength, an angle of incidence and the thicknesses
 * of the layers a sweep moves, and the answer is one quantity of one family at each (quantities.js).
 * A sweep of a layer thickness is a list of designs that differ in that thickness, which the
 * backend reads each point in.
 */

import { sweptLayersKey } from './axisVars.js';
import { phaseMember, quantityFamily } from './quantities.js';
import type { SavedDesign } from '../../io/newDesign.js';
import type { Axis } from '../../../components/windows/analysis/plotEngine/curveEdits.js';
type Point = { lambda: number; theta: number; thk?: Record<string, number> };
type Request = { family: string; side?: string; polarization?: string; response?: string };
type Run = (operation: string, payload: object) => Promise<unknown>;

// A phase quantity's member, as the backend names it.
const PHASE_KEYS: Record<string, string> = { phase: 'phaseDeg', gd: 'gd', gdd: 'gdd', tod: 'tod' };

/**
 * `design` with the layers of its swept side (axisVars.js sweptSide) at the thicknesses
 * `thicknesses` gives, { layerIndex: nm }. A layer the design lacks is left as it is. A symmetric
 * design's back is its front reversed, so the twin moves too.
 */
export function withThicknesses(design: SavedDesign, thicknesses: Record<string, number>) {
    const key = sweptLayersKey(design);
    const layers = (design[key] || []).slice();
    for (const [index, thickness] of Object.entries(thicknesses)) {
        const layerIndex = index as unknown as number;
        if (layers[layerIndex]) layers[layerIndex] = { ...layers[layerIndex], thickness };
    }
    if (design.surfaceMode !== 'symmetric') return { ...design, [key]: layers };
    const back = [...layers].reverse().map(layer => ({ ...layer, id: layer.id ? `b-${layer.id}` : layer.id }));
    return { ...design, [key]: layers, backLayers: back };
}

/**
 * What the backend is asked for an axis `{ quantity, polarization, side }`: its family and the
 * settings the family reads.
 */
export function quantityRequest(axis: Axis): Request {
    const family = quantityFamily(axis.quantity);
    if (family === 'optical') return { family, side: axis.side, polarization: axis.polarization };
    if (family === 'phase') {
        return { family, side: axis.side, polarization: axis.polarization, response: phaseMember(axis.quantity)!.response };
    }
    if (family === 'ellipsometric') return { family, side: axis.side };
    return { family: 'merit' };
}

/** The number a point's value gives for `quantity`: NaN where there is none. */
export function valueOf(quantity: string, value: unknown) {
    const family = quantityFamily(quantity);
    let number;
    const fields = value as Record<string, number | null | undefined> | null | undefined;
    if (family === 'phase') number = fields?.[PHASE_KEYS[phaseMember(quantity)!.member!]!];
    else if (family === 'merit') number = fields?.mf;
    else number = fields?.[quantity];
    return number == null ? NaN : number;
}

/**
 * The raw values of `request` (quantityRequest) at `points`, in order, each
 * `{ lambda, theta, thk? }` with `thk` the layer thicknesses of that point, { layerIndex: nm }.
 * `run(operation, payload)` asks the backend.
 */
export async function readPoints(run: Run, design: SavedDesign, points: Point[], request: Request): Promise<unknown[]> {
    const designs: SavedDesign[] = [];
    const slots = new Map<string, number>();
    const named = points.map((point) => {
        const key = point.thk ? JSON.stringify(point.thk) : '';
        if (!slots.has(key)) {
            slots.set(key, designs.length);
            designs.push(point.thk ? withThicknesses(design, point.thk) : design);
        }
        return { design: slots.get(key), lambda: point.lambda, theta: point.theta };
    });
    const answer = await run('plotPoints', { designs, points: named, quantity: request }) as { values: unknown[] };
    return answer.values;
}
