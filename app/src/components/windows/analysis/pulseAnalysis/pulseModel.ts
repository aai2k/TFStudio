/**
 * The pulse the Pulse Analysis window sends to the backend, from its settings and the spectrum
 * kept on the design. The run itself, what is drawn and the numbers reported, is the
 * backend's `pulseAnalysis` analysis.
 */

import { spectrumCentroidOmega, wavelengthFromOmega } from '../../../../utils/physics/pulsePropagation.js';
import { X_UNITS, xToNm } from '../../../../utils/io/spectrumTable.js';

type Spectrum = { xUnit?: string; rows?: number[][] } | null | undefined;
type Settings = { source: string; shape: string; centerWavelength: number; duration: number;
    bandwidth: number; order: number; spectrum: Spectrum; gdd: number; tod: number };

// Units of the first column against which an intensity is per unit wavelength,
// as a spectrometer records it. Wavenumber and photon energy are proportional
// to frequency, so an intensity against either is per unit frequency already.
const WAVELENGTH_UNITS = new Set<string>([X_UNITS.NM, X_UNITS.UM]);

/**
 * A spectrum kept on the design, { xUnit, rows: [[x, intensity, phase]] } as
 * it was typed or read, as the pulse code reads a table: wavelength in nm,
 * intensity per unit frequency, phase in rad or none. Against wavelength the
 * intensity is per unit wavelength and becomes per unit frequency by
 * |dλ/dω| = λ²/2πc, the constant dropping out with the normalisation.
 * Undefined when there is no spectrum.
 */
export function spectrumTable(spectrum: Spectrum) {
    if (!spectrum?.rows?.length) return undefined;
    const xUnit = spectrum.xUnit || X_UNITS.NM;
    const wavelengthNm = spectrum.rows.map(row => xToNm(row[0]!, xUnit));
    const perWavelength = WAVELENGTH_UNITS.has(xUnit);
    const phased = spectrum.rows.some(row => Number.isFinite(row[2]));
    return {
        wavelengthNm,
        intensity: spectrum.rows.map((row, index) => (perWavelength ? row[1]! * wavelengthNm[index]! ** 2 : row[1]!)),
        phaseRad: phased ? spectrum.rows.map(row => row[2]) : undefined,
    };
}

/** The centroid in frequency of a spectrum kept on the design, as a vacuum wavelength in nm, or NaN. */
export function spectrumCentroidNm(spectrum: Spectrum) {
    const table = spectrumTable(spectrum);
    return table ? wavelengthFromOmega(spectrumCentroidOmega(table)) : NaN;
}

/** That centroid as the centre wavelength field takes it, to the hundredth of a nanometre. */
export function spectrumCentreField(spectrum: Spectrum) {
    return Math.round(spectrumCentroidNm(spectrum) * 100) / 100;
}

/** The pulse the backend reads, from the window's settings and the design's spectrum. */
export function pulseFromSettings(settings: Settings) {
    const fromFile = settings.source === 'file';
    return {
        shape: fromFile ? 'table' : settings.shape,
        centerWavelengthNm: settings.centerWavelength,
        durationFs: settings.duration,
        bandwidthNm: settings.bandwidth,
        order: settings.order,
        table: fromFile ? spectrumTable(settings.spectrum) : undefined,
        gddFs2: settings.gdd || 0,
        todFs3: settings.tod || 0,
    };
}
