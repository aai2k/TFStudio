import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
type Session = { lambda: number; side: string; axisRefLambda: number; theta: number; pol: string;
    showTable: boolean; xUnit: string; quantity: string; component: string; axisRefFromDesign: boolean };

/** Side to show when a design is selected: whichever side carries the coating. */
function preferredSide(design: SavedDesign | null | undefined, current: string) {
    const hasFront = !!design?.frontLayers?.length;
    const hasBack = !!design?.backLayers?.length;
    if (!hasFront && hasBack) return 'back';
    return hasFront ? 'front' : current;
}

// The wavelength, nm, the window computes the field of a design with no
// reference wavelength at, which the API's electricField falls back to too.
export const EFIELD_LAMBDA_NM = 550;

export const eFieldSession = createWindowSession<Session, SavedDesign | null | undefined>({
    ...sessionDefaults('eFieldEvaluation') as Omit<Session, 'lambda' | 'side' | 'axisRefLambda'>,
    lambda: EFIELD_LAMBDA_NM,
    side: 'front',
    axisRefLambda: 550,
}, {
    id: 'eFieldEvaluation',
    // The two wavelengths and the side follow the selected design, so they are
    // not declared in the registry and not saved as defaults. Whether the depth
    // axis takes its λ₀ from the design is a preference and is declared there.
    savable: registryKeys('eFieldEvaluation') as (keyof Session)[],
    onDesignChange: (design, current) => {
        const lambda = design?.referenceWavelength;
        return {
            ...(lambda ? { lambda, axisRefLambda: lambda } : null),
            side: preferredSide(design, current.side),
        };
    },
});
