import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';

export type SensitivitySession = { mode: string; relPct: number; absDeltaNm: number; includeLocked: boolean; scale: string; showChart: boolean };

// Perturbation size and scale are preferences about how to read the result, not
// properties of the coating, so they carry across a design change unchanged.
//
// The shipped values come from the analysis registry, which is also what
// Settings → Analysis edits: mode, the two perturbation sizes, the scale, and
// whether the bar-chart strip starts open.
export const layerSensitivitySession = createWindowSession<SensitivitySession>(sessionDefaults('layerSensitivity') as SensitivitySession, {
    id: 'layerSensitivity',
    savable: registryKeys('layerSensitivity') as (keyof SensitivitySession)[],
});
