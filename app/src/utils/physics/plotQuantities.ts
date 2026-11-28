/**
 * Plot Engine: the pure helpers the windows use: what a quantity is, what an axis variable is,
 * the shape of a curve and of a surface specification. Curves and surfaces are computed by the
 * backend (plotEngine/curveRunner.js and surfaceRunner.js).
 */

export {
    POLARIZATIONS, SURFACE_MODES, DASHES, LAMBDA_STEP_NM,
    makeDefaultCurve, curveNumber, normalizeCurve, xSamples, curveSweep, yAxisLabel, yFormatter,
} from './plotQuantities/curves.js';

export {
    SWEEP, QUANTITIES, phaseMember, quantityFamily, quantitySides, takesPolarization, isFraction,
} from './plotQuantities/quantities.js';

export {
    parseAxisVar, isLayerVar, axisVarUnit, sweptSide, sweptLayers,
    buildAxisVarOptions, layerNumber, layerSymbol, layerTag, buildAxisTargetOptions, defaultAxisRange,
} from './plotQuantities/axisVars.js';

export {
    Z_QUANTITIES, COLORSCALES, axisSampleCount,
    makeDefaultSurfaceSpec, surfaceAxisLabel,
} from './plotQuantities/surfaceSpec.js';