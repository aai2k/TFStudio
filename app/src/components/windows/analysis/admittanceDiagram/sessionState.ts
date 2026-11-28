import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
type Session = { lambda: number; theta: number; view: string; pol: string; side: string; showTable: boolean };

// The wavelength, nm, the window shows a design with no reference wavelength
// at, which the API's admittance falls back to too.
export const ADMITTANCE_LAMBDA_NM = 550;

export const admittanceSession = createWindowSession<Session, SavedDesign | null | undefined>({
    ...sessionDefaults('admittanceDiagram') as Omit<Session, 'lambda'>,
    lambda: ADMITTANCE_LAMBDA_NM,
}, {
    id: 'admittanceDiagram',
    // The wavelength is reseeded from the design's reference wavelength, so it
    // is not a default the registry declares.
    savable: registryKeys('admittanceDiagram') as (keyof Session)[],
    onDesignChange: (design: SavedDesign | null | undefined) => (design?.referenceWavelength
        ? { lambda: design.referenceWavelength }
        : null),
});
