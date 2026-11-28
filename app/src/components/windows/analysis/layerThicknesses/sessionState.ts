import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.ts';
import type { Design } from './thicknessModel.ts';
type Session = { units: string; side: string; showTable: boolean; lambda: number };

// The λ₀, nm, the window shows a design with no reference wavelength at,
// which the API's layerThicknesses falls back to too.
export const THICKNESS_LAMBDA_NM = 550;

export const thicknessSession = createWindowSession<Session, Design>({
    ...sessionDefaults('layerThicknesses') as Omit<Session, 'lambda'>,
    lambda: THICKNESS_LAMBDA_NM,
}, {
    id: 'layerThicknesses',
    // λ₀ is reseeded from the design's reference wavelength, so it is not saved.
    savable: registryKeys('layerThicknesses') as (keyof Session)[],
    onDesignChange: design => {
        const lambda = design?.referenceWavelength;
        return lambda ? { lambda } : null;
    },
});
