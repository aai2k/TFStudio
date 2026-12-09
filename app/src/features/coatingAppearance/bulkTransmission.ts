import type { LinearRgb } from './optics.js';

export type BulkTransmission = { rgb: Float32Array; ratePerMm: number; logStep: number };

/** Integrate Beer–Lambert transmission over the illuminant at a grid of path lengths. */
export function tabulateBulkTransmission(wavelengthsNm: number[], extinction: number[], color: (spectrum: number[]) => LinearRgb): BulkTransmission | undefined {
    // Macleod, 5th ed., Eq. 2.37, p. 18. One millimetre is 10^6 nm.
    const rates = wavelengthsNm.map((nm, i) => 4 * Math.PI * extinction[i]! * 1e6 / nm);
    if (rates.some(rate => !Number.isFinite(rate) || rate < 0)) throw new Error('Invalid substrate extinction coefficient.');
    const ratePerMm = Math.max(...rates);
    if (ratePerMm === 0) return undefined;
    const minAbsorbingRate = Math.min(...rates.filter(rate => rate > 0));
    const count = 512;
    // Extend the grid until even the weakest absorbing wavelength has < 2e-14 transmission.
    // The log spacing keeps the smallest, most strongly absorbing path lengths resolved.
    const logStep = Math.log1p(32 * (ratePerMm / minAbsorbingRate)) / (count - 1);
    const rgb = new Float32Array(3 * count);
    for (let i = 0; i < count - 1; i++) {
        const distanceMm = Math.expm1(i * logStep) / ratePerMm;
        rgb.set(color(rates.map(rate => Math.exp(-rate * distanceMm))), i * 3);
    }
    rgb.set(color(rates.map(rate => rate === 0 ? 1 : 0)), 3 * (count - 1));
    return { rgb, ratePerMm, logStep };
}

export function sampleBulkTransmission(table: BulkTransmission | undefined, distanceMm: number): LinearRgb {
    if (!table) return [1, 1, 1];
    const { rgb, ratePerMm, logStep } = table;
    const last = rgb.length / 3 - 1;
    const position = Math.min(last, Math.log1p(distanceMm * ratePerMm) / logStep);
    const lower = Math.min(last - 1, Math.floor(position));
    const t = position - lower;
    const channel = (i: number) => rgb[3 * lower + i]! * (1 - t) + rgb[3 * (lower + 1) + i]! * t;
    return [channel(0), channel(1), channel(2)];
}
