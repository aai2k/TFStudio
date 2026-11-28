// The floor and ceiling (nm) a merit function's MNT and MXT rows set on the layers of a design, for the
// synthesis windows that hand them to the backend as the run's limits.

import { hasEnvironments } from '../environments/environments.js';
import { thicknessBound } from '../environments/environmentMerit.js';
import { runMaterialIds } from '../../components/windows/optimization/synthesisShared/minThickness.js';
type Design = Parameters<typeof runMaterialIds>[0];
type Operand = { type: string; target: number; [key: string]: unknown };
type Plan = { pool: { id: string }[]; dMin: number };

// The floor and ceiling (nm) the MNT and MXT rows of `enabled` set on the layers of `design`: 0
// and Infinity without such a row. On a design with environments each row is read in every
// environment it is scored in, with the factors of the materials the layers and `pool` hold.
function rowBounds(design: Design, enabled: Operand[], pool: Plan['pool']) {
    if (hasEnvironments(design)) {
        const materials = runMaterialIds(design, pool.map(material => material.id));
        return {
            minNm: thicknessBound(design, enabled, 'MNT', materials as string[]) ?? 0,
            maxNm: thicknessBound(design, enabled, 'MXT', materials as string[]) ?? Infinity,
        };
    }
    const minimums = enabled.filter(op => op.type === 'MNT' && Number.isFinite(op.target));
    const maximums = enabled.filter(op => op.type === 'MXT' && Number.isFinite(op.target));
    return {
        minNm: minimums.length ? Math.max(...minimums.map(op => op.target)) : 0,
        maxNm: maximums.length ? Math.min(...maximums.map(op => op.target)) : Infinity,
    };
}

// The thinnest and thickest a layer may be: the settings' floor raised to the strictest MNT row,
// and the ceiling the MXT rows set, at least 1 nm above the floor, or Infinity without one.
export function thicknessLimits(design: Design, enabled: Operand[], plan: Plan) {
    const { minNm, maxNm } = rowBounds(design, enabled, plan.pool);
    const dMin = Math.max(plan.dMin, minNm);
    return { dMin, dMax: Math.max(dMin + 1, maxNm) };
}
