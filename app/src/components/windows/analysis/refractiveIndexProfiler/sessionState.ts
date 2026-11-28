import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

type Session = { lambda: number; quantity: string; side: string; showTable: boolean };

// The wavelength, nm, the window shows a design with no reference wavelength
// at, which the API's indexProfile falls back to too.
export const PROFILER_LAMBDA_NM = 550;

export const profilerSession = createWindowSession<Session, SavedDesign | null | undefined>({
    ...sessionDefaults('refractiveIndexProfiler') as Omit<Session, 'lambda'>,
    lambda: PROFILER_LAMBDA_NM,
}, {
    id: 'refractiveIndexProfiler',
    // The wavelength is reseeded from the design's reference wavelength.
    savable: registryKeys('refractiveIndexProfiler') as (keyof Session)[],
    onDesignChange: design => {
        const lambda = design?.referenceWavelength;
        return lambda ? { lambda } : null;
    },
});
