/**
 * The measured Ψ/Δ a design carries, and the documents this window writes.
 *
 * Ellipsometric curves are kept in their own list on the design rather than
 * beside the photometric ones. They are a different measurement made on a
 * different instrument: they have no percent-or-fraction scale, no s/p
 * polarization to choose, they mean nothing without an angle of incidence, and
 * Δ carries a sign convention that differs between instruments. Ψ and Δ are
 * separate curves with separate conditions: each fits on its own.
 */

import { curvesToCsv, measuredCurveData, X_UNITS, type makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { nmToX } from '../../../../utils/io/spectrumTable/conversions.js';

type Curve = ReturnType<typeof makeMeasuredCurve>;
type Design = { name?: string; measuredEllipsometry?: Curve[] } | null | undefined;
type Column = { quantity?: string | null; values?: number[] };
type Spectrum = { x: number[]; psi: (number | null)[]; delta: (number | null)[] };
type Quantity = 'PSI' | 'DEL';

function finite(values: number[] | null | undefined) {
    return (values || []).filter(Number.isFinite);
}

/**
 * Which of a file's columns are Ψ and which are Δ.
 *
 * A column that names itself is taken at its word. Otherwise the values decide,
 * and one thing about them is definitional rather than a guess: Ψ is the
 * arctangent of a magnitude ratio, so it cannot leave 0 to 90 degrees, while Δ
 * runs over a full turn. A column that goes above 90, or below zero, is
 * therefore Δ and cannot be Ψ.
 *
 * Where that settles nothing, the file order stands. Ψ before Δ is what the
 * exports we have seen write, Accurion excepted, and the operator can swap the
 * two in one click. Guessing here is safe in a way it would not be in a general
 * spectrum importer: every file opened in this window is an ellipsometric one.
 */
export function typeColumns(columns: readonly Column[] | null | undefined): (Quantity | null)[] {
    const named = (columns || []).map(column =>
        (column.quantity === 'PSI' || column.quantity === 'DEL' ? column.quantity : null));
    if (named.some(Boolean)) return named;
    if (columns?.length !== 2) return named;

    const outsidePsi = columns.map((column) => {
        const values = finite(column.values);
        return values.length > 0 && values.some(value => value > 90 || value < 0);
    });
    if (outsidePsi[0] !== outsidePsi[1]) {
        return outsidePsi[0] ? ['DEL', 'PSI'] : ['PSI', 'DEL'];
    }
    return ['PSI', 'DEL'];
}

/**
 * A Δ column that never leaves -1 to 1 is cos Δ, not degrees.
 *
 * At least one real instrument writes tan Ψ and cos Δ under column headings
 * that say PSI and DELTA. Read as degrees the numbers are legal and the error
 * is invisible, so the window says so rather than letting a fit run on them.
 */
export function looksLikeCosDelta(curve: Curve | null | undefined) {
    if (!curve || curve.quantity !== 'DEL') return false;
    if (curve.cosDelta != null) return curve.cosDelta;
    const values = finite(curve.y);
    return values.length > 0 && values.every(value => value >= -1 && value <= 1)
        && values.some(value => value < 0);
}

/** The design's measured ellipsometry, always an array. */
export function ellipsometryCurves(design: Design) {
    return design?.measuredEllipsometry || [];
}

/** The two signs a file may write Δ in, as choices. */
export function deltaConventionItems(mx: { deltaAzzam: string; deltaAzzamTip: string; deltaReversed: string; deltaReversedTip: string }) {
    return [
        { id: 'azzam', label: mx.deltaAzzam, title: mx.deltaAzzamTip },
        { id: 'reversed', label: mx.deltaReversed, title: mx.deltaReversedTip },
    ];
}

/** What the preview chart draws for one curve or one pair. */
export function chartData(curves: Curve[], xLabel: string) {
    const psi = (curves || []).find(curve => curve.quantity === 'PSI');
    const delta = (curves || []).find(curve => curve.quantity === 'DEL');
    const source = psi || delta;
    if (!source) return null;
    return {
        x: measuredCurveData(source).x,
        psi: psi ? measuredCurveData(psi).y : [],
        delta: delta ? measuredCurveData(delta).y : [],
        xLabel,
    };
}

function safeBase(design: Design) {
    return (design?.name || 'ellipsometry').replace(/[^\w.-]+/g, '_');
}

/** Measured Ψ/Δ as a CSV document. */
export function measuredDocument(design: Design, { curves, xUnit = X_UNITS.NM }: { curves: Curve[]; xUnit?: string }) {
    return {
        text: curvesToCsv(curves, { xUnit, asPercent: false }),
        fileName: `${safeBase(design)}_measured_psi_delta.csv`,
    };
}

/**
 * The design's own Ψ/Δ as a CSV document, from `spectrum`, `{ x, psi, delta }` as the
 * backend's `ellipsometrySweeps` gives it.
 *
 * Δ is written in the convention the spectrum was asked for, so a file exported for an
 * instrument's software reads the same way that instrument's own files do.
 */
export function calculatedDocument(design: Design, options: { thetaDeg: number; side: string; deltaConvention: string; xUnit?: string }, spectrum: Spectrum) {
    const { thetaDeg, side, deltaConvention, xUnit } = options;
    const { delta } = spectrum;
    const unit = xUnit || X_UNITS.NM;
    const header = ['Wavelength (nm)', 'Psi (deg)', 'Delta (deg)'];
    header[0] = unit === X_UNITS.EV ? 'Photon energy (eV)'
        : unit === X_UNITS.UM ? 'Wavelength (µm)'
            : unit === X_UNITS.CM1 ? 'Wavenumber (cm-1)' : 'Wavelength (nm)';
    const rows = spectrum.x.map((lambda, index) => [
        nmToX(lambda, unit),
        spectrum.psi[index],
        delta[index],
    ].join(','));
    return {
        text: [`# ${design?.name || 'design'}`, `# AOI ${thetaDeg} deg, ${side} side`, `# Delta convention: ${deltaConvention}`,
            header.join(','), ...rows].join('\n') + '\n',
        fileName: `${safeBase(design)}_calculated_psi_delta.csv`,
    };
}
