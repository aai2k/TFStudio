import type en from '../../../../constants/locales/en.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';

type Curve = ReturnType<typeof makeMeasuredCurve>;
type CurveSamples = NonNullable<Parameters<typeof sampleMeasuredCurve>[0]>;
type Design = Parameters<typeof designRangeCoverage>[0];
type SampleOptions = NonNullable<Parameters<typeof sampleMeasuredCurve>[1]>;
type FitOptions = SampleOptions & { weight?: number; clipToCoverage?: boolean };

/**
 * Fitting a design to a measured Ψ or Δ: the merit block a curve becomes, and
 * the way back from the blocks to the curves.
 *
 * The mechanism is the measured-curve block Measured Spectra generates for a
 * spectrum. What an ellipsometric curve needs beyond it: a Δ block records the
 * sign convention its file was written in, a uniform resample of Δ has to
 * respect that Δ is an angle, and a curve at normal incidence or on the back
 * side is refused.
 *
 * Ψ and Δ are fitted one curve at a time. Ψ alone over a spectral range
 * determines the thicknesses of a known stack, so does Δ alone, and a Δ taken
 * at another angle is simply another target. Only n,k Characterization needs
 * both halves of one measurement, to solve for two unknowns per wavelength.
 */

import { sampleMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { designRangeCoverage } from '../../../../utils/materials/materialRange.js';
import {
    isEllipsometricMeasuredCurve, makeMeasuredCurveOperand,
} from '../../../../utils/physics/optimizer.js';
import { orphanFitBlocksIn, restoredFitCurvesIn } from '../fitTargetCurves.js';
import { defaultMeasuredFitOptions, evaluatedMeasurementSide } from '../spectrumExchange/model.js';

// Δ lives on a circle. A uniform resample interpolates the unwrapped angle and
// wraps the result back, because interpolating raw degrees across the 360°
// cut invents targets passing through 180°. The measured and thinned grids
// keep the readings as written.
export function unwrappedDegrees(values: number[]) {
    const out = values.slice();
    for (let index = 1; index < out.length; index++) {
        let step = out[index]! - out[index - 1]!;
        while (step > 180) { out[index] = out[index]! - 360; step = out[index]! - out[index - 1]!; }
        while (step < -180) { out[index] = out[index]! + 360; step = out[index]! - out[index - 1]!; }
    }
    return out;
}

const wrapDegrees = (value: number) => ((value % 360) + 360) % 360;

export function sampleDeltaCurve(curve: CurveSamples, options: SampleOptions) {
    if (options.mode !== 'uniform') return sampleMeasuredCurve(curve, options);
    const sampled = sampleMeasuredCurve({ ...curve, y: unwrappedDegrees(curve.y || []) }, options);
    return { ...sampled, targets: sampled.targets.map(wrapDegrees) };
}

// Ψ and Δ are evaluated on the front stack alone, so a curve measured on the
// back side, or a design evaluated on its back side, is refused. So is a curve
// at normal incidence, where Ψ and Δ carry nothing about the film.
function fitRefusal(design: Design, curve: Curve | null) {
    if (!curve) return 'empty';
    if (!((curve.aoi ?? 0) > 0)) return 'aoi';
    if ((curve.side || 'front') !== 'front') return 'backSide';
    return evaluatedMeasurementSide(design as Parameters<typeof evaluatedMeasurementSide>[0]) === 'front' ? null : 'side';
}

/**
 * The merit block that fits a design to one measured Ψ or Δ.
 *
 * A Δ block records the convention its points were written in; the engine
 * converts on the way in.
 */
export function ellipsometryFitSnapshot(design: Design, curve: Curve | null, options: FitOptions = {}) {
    const refused = (error: string) => ({ operand: null, error });
    const refusal = fitRefusal(design, curve);
    if (refusal) return refused(refusal);
    const config = { ...defaultMeasuredFitOptions(curve!), ...options };
    const coverage = designRangeCoverage(design, [config.rangeMin, config.rangeMax]);
    const safeRange = config.clipToCoverage !== false && coverage.offenders.length
        ? coverage.covered
        : null;
    const delta = curve!.quantity === 'DEL';
    const sampled = (delta ? sampleDeltaCurve : sampleMeasuredCurve)(curve!, { ...config, safeRange });
    if (sampled.error || !sampled.lambdas.length) {
        return { ...refused(sampled.error || 'range'), sampled, coverage };
    }
    const operand = makeMeasuredCurveOperand({
        curveId: curve!.id || null,
        curveName: curve!.name || 'Measured curve',
        quantity: curve!.quantity,
        aoi: curve!.aoi,
        pol: 'avg',
        side: 'front',
        gridMode: config.mode,
        sourceSpacingNm: sampled.spacingNm,
        sampleLambdas: sampled.lambdas,
        sampleTargets: sampled.targets,
        weight: Number.isFinite(config.weight) && config.weight >= 0 ? config.weight : 1,
        ...(delta ? { deltaConvention: curve!.deltaConvention || 'azzam' } : {}),
    });
    return { operand, sampled, coverage, error: null };
}

/** Ellipsometric fit blocks whose curve is not on this design; see fitTargetCurves.js. */
export function orphanEllipsometryFitBlocks(design: Design) {
    return orphanFitBlocksIn(design, 'measuredEllipsometry', isEllipsometricMeasuredCurve);
}

/** The Ψ/Δ curves for every orphaned block, with the blocks pointed at them. */
export function restoredEllipsometryCurves(design: Design) {
    return restoredFitCurvesIn(design, 'measuredEllipsometry', isEllipsometricMeasuredCurve);
}

/**
 * The strings the fit dialog reads. It is the dialog Measured Spectra uses,
 * with the lines that differ for an ellipsometric curve swapped in.
 */
export function fitDialogText(t: typeof en) {
    const mx = t.measuredEllipsometry;
    return {
        ...t.spectrumExchange,
        fitTitle: mx.fitTitle,
        fitSamples: mx.fitSamples,
        fitErrors: { ...t.spectrumExchange.fitErrors, ...mx.fitErrors },
    };
}
