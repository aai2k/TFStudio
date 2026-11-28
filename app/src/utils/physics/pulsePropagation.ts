/**
 * What the Pulse Analysis window needs of the pulse code on its own side: the check that a
 * pulse has what its shape needs, the conversions between wavelength and angular frequency,
 * the transform-limited widths the controls show, and the centroid of a spectrum table. The
 * propagation itself is the backend's `pulseAnalysis` analysis.
 *
 * Units: time fs, angular frequency rad/fs, wavelength nm. A pulse is
 * { shape, centerWavelengthNm, durationFs, bandwidthNm, order, table, gddFs2, todFs3 }, a
 * table { wavelengthNm, intensity, phaseRad } with the intensity per unit frequency.
 */

const C_NM_PER_FS = 299.792458;
const SECH2_FWHM_PER_T0 = 2 * Math.log(1 + Math.SQRT2);
type Table = { wavelengthNm: number[]; intensity: number[]; phaseRad?: (number | undefined)[] | null };
type Pulse = { shape: string; centerWavelengthNm: number; durationFs: number; bandwidthNm: number; order: number; table?: Table | null };

function carrierOmega(centerWavelengthNm: number) {
    return 2 * Math.PI * C_NM_PER_FS / centerWavelengthNm;
}

/** Vacuum wavelength in nm of an angular frequency in rad/fs. */
export function wavelengthFromOmega(omega: number) {
    return 2 * Math.PI * C_NM_PER_FS / omega;
}

/** Intensity FWHM in wavelength, nm, of a profile symmetric in ω, from its width in rad/fs. */
export function wavelengthWidthFromOmegaWidth(centerWavelengthNm: number, widthRadPerFs: number) {
    const omega0 = carrierOmega(centerWavelengthNm);
    const half = widthRadPerFs / 2;
    return half < omega0 ? wavelengthFromOmega(omega0 - half) - wavelengthFromOmega(omega0 + half) : NaN;
}

/**
 * Intensity FWHM in angular frequency of a transform-limited Gaussian or sech² pulse of
 * intensity FWHM τ in time.
 */
export function transformLimitedOmegaWidth(shape: string, durationFs: number) {
    if (shape === 'sech2') return 4 * Math.log(1 + Math.SQRT2) * SECH2_FWHM_PER_T0 / (Math.PI * durationFs);
    return 4 * Math.LN2 / durationFs;
}

/**
 * The rows of a spectrum table the pulse reads: positive wavelength, finite phase and
 * intensity not below zero, in order of rising ω, the first of any rows that share an ω. A
 * table with a phase drops a row whose phase is missing.
 */
function tableRows(table: Table) {
    return table.wavelengthNm
        .map((wavelengthNm, index) => ({
            omega: wavelengthNm > 0 ? carrierOmega(wavelengthNm) : NaN,
            intensity: table.intensity[index]!,
            phase: table.phaseRad ? table.phaseRad[index]! : 0,
        }))
        .filter(row => Number.isFinite(row.omega) && row.intensity >= 0 && Number.isFinite(row.phase))
        .sort((left, right) => left.omega - right.omega)
        .filter((row, index, sorted) => index === 0 || row.omega > sorted[index - 1]!.omega);
}

/**
 * Centroid in angular frequency, rad/fs, of a spectrum table, ∫ω·I dω / ∫I dω, by the
 * trapezoid rule over the rows the pulse reads; NaN when it carries no light.
 */
export function spectrumCentroidOmega(table: Table) {
    const rows = tableRows(table);
    let weight = 0;
    let moment = 0;
    for (let index = 1; index < rows.length; index++) {
        const [left, right] = [rows[index - 1]!, rows[index]!];
        const width = right.omega - left.omega;
        weight += width * (left.intensity + right.intensity) / 2;
        moment += width * (left.omega * left.intensity + right.omega * right.intensity) / 2;
    }
    return weight > 0 ? moment / weight : NaN;
}

// Whether a table holds two rows the pulse reads and light in at least one.
function readableTable(table: Table | null | undefined) {
    if (!table?.wavelengthNm) return false;
    const rows = tableRows(table);
    return rows.length >= 2 && rows.some(row => row.intensity > 0);
}

// What each shape needs before it can be modelled, as [problem, satisfied].
const SHAPE_NEEDS: Record<string, [string, (pulse: Pulse) => boolean][]> = {
    gaussian: [['duration', pulse => pulse.durationFs > 0]],
    sech2: [['duration', pulse => pulse.durationFs > 0]],
    superGaussian: [['bandwidth', pulse => pulse.bandwidthNm > 0], ['order', pulse => pulse.order > 0]],
    table: [['table', pulse => readableTable(pulse.table)]],
};

/** Why a pulse cannot be modelled, or null. */
export function pulseProblem(pulse: Pulse) {
    const needs: [string, (value: Pulse) => boolean][] = [['centerWavelength', value => value.centerWavelengthNm > 0], ...(SHAPE_NEEDS[pulse.shape] || [])];
    return needs.find(([, satisfied]) => !satisfied(pulse))?.[0] ?? null;
}
