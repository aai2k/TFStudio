import { gridEvenIn } from '../../../../utils/physics/spectralAxis.js';
import { EFIELD_LAMBDA_NM } from '../eFieldEvaluation/sessionState.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ErrorAnalysisSession, FieldMonteCarloView, MonteCarloView } from './monteCarloTypes.js';

/** Only positive-thickness films produce an electric-field profile. */
export function fieldSides(design: SavedDesign | null | undefined) {
    return {
        front: !!design?.frontLayers.some(layer => (layer.thickness ?? 0) > 0),
        back: !!design?.backLayers.some(layer => (layer.thickness ?? 0) > 0),
    };
}

function fieldView(session: ErrorAnalysisSession, design: SavedDesign | null | undefined, reference: number): FieldMonteCarloView {
    const sides = fieldSides(design);
    const preferred = session.fieldSide;
    const other = preferred === 'front' ? 'back' : 'front';
    const side = !sides[preferred] && sides[other] ? other : preferred;
    const axisRefNm = session.fieldAxisFromDesign ? reference : session.fieldAxisReference ?? reference;
    return {
        kind: 'field', side, theta: session.fieldTheta, polarization: session.fieldPolarization,
        wavelengthNm: session.fieldWavelength ?? reference, quantity: session.fieldQuantity,
        component: session.fieldComponent, xUnit: session.fieldXUnit, axisRefNm,
    };
}

export function monteCarloView(session: ErrorAnalysisSession, design: SavedDesign | null | undefined): MonteCarloView {
    const reference = design?.referenceWavelength;
    const designReference = reference && reference > 0 ? reference : EFIELD_LAMBDA_NM;
    if (session.viewKind === 'field') return fieldView(session, design, designReference);
    if (session.viewKind === 'delay') {
        return {
            kind: 'delay', side: session.delaySide, theta: session.delayTheta, polarization: session.delayPolarization,
            lambdaStart: session.delayStart, lambdaEnd: session.delayEnd, response: session.delayResponse,
            quantity: session.delayQuantity, referenceNm: session.delayShowReference ? session.delayReference ?? designReference : undefined,
        };
    }
    return {
        kind: 'spectrum', side: session.spectrumSide, theta: session.theta,
        polarization: session.polarization as MonteCarloView['polarization'],
        char: session.char as 'R' | 'T' | 'A',
        lambdaStart: session.lambdaStart, lambdaEnd: session.lambdaEnd, lambdaStep: session.lambdaStep,
        wavenumberStep: session.wavenumberStep, evenIn: gridEvenIn(session.spectralUnit), spectralUnit: session.spectralUnit,
        yScale: session.spectrumYScale === 'OD' && session.char !== 'T' ? 'percent' : session.spectrumYScale,
    };
}
