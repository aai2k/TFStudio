import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import { sideHasLayers } from './model.js';
import type { Design } from './model.js';

type Session = { side: string; lambdaNm: number; mode: string; lambdaStart: number; lambdaEnd: number;
    lambdaStep: number; thetaDeg: number; angleStart: number; angleEnd: number; angleStep: number;
    deltaConvention: string; showPsi: boolean; showDelta: boolean; showTable: boolean };

/** Move off a side the newly selected design has no layers on. */
function preferredSide(design: Design, current: string) {
    if (!design || sideHasLayers(design, current)) return current;
    if (current === 'front' && sideHasLayers(design, 'back')) return 'back';
    if (current === 'back' && sideHasLayers(design, 'front')) return 'front';
    return current;
}

// The wavelength, nm, the angular sweep shows a design with no reference
// wavelength at, which the API's ellipsometryVsAngle falls back to too.
export const ELLIPSOMETRY_LAMBDA_NM = 550;

export const ellipsometrySession = createWindowSession<Session, Design>({
    ...sessionDefaults('ellipsometryEvaluation') as Omit<Session, 'side' | 'lambdaNm'>,
    side: 'front',
    lambdaNm: ELLIPSOMETRY_LAMBDA_NM,
}, {
    id: 'ellipsometryEvaluation',
    // The single wavelength and the side follow the selected design.
    savable: registryKeys('ellipsometryEvaluation') as (keyof Session)[],
    onDesignChange: (design, current) => ({
        ...(design?.referenceWavelength ? { lambdaNm: design.referenceWavelength } : null),
        side: preferredSide(design, current.side),
    }),
});
