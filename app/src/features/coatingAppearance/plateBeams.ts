import type { AppearanceSpectrum, LinearRgb, OpticalTable } from './optics.js';

export const PLATE_ENGINE_MISMATCH = 'PLATE_ENGINE_MISMATCH';
// Sixteen pairs keep the worst transmitted color error below 0.8 ΔE00
// in the 0–80° dielectric mirror sweep while bounding the work per ray.
const plateExitLimit = 32;

export type PlatePowers = {
    Rs: number[]; Rp: number[]; Ts: number[]; Tp: number[];
    roundTripS: number[]; roundTripP: number[];
};

export type PlateBeams = OpticalTable & {
    primary: Float32Array;
    /** In crossing order, starting with direct transmission and the first rear return. */
    exits: Float32Array[];
    /** Both endpoints of each interpolation interval must have enough beams. */
    counts: Uint8Array;
};

type Integrate = (power: number[]) => LinearRgb;

function polarized(row: Partial<PlatePowers>, length: number): PlatePowers {
    for (const values of [row.Rs, row.Rp, row.Ts, row.Tp, row.roundTripS, row.roundTripP]) {
        if (values?.length !== length || !values.every(Number.isFinite)) throw new Error(PLATE_ENGINE_MISMATCH);
    }
    return row as PlatePowers;
}

// Macleod, Thin-Film Optical Filters, 5th ed., Eqs. 2.165 and 2.169, pp. 61-63.
// Each pair of exits has one more round trip at the same transverse index.
// Average s and p only after multiplying their wavelength-dependent powers.
function integrateExits(row: PlatePowers, tables: Float32Array[], angle: number, color: Integrate) {
    const { Ts, Tp, Rs, Rp, roundTripS, roundTripP } = row;
    const s = new Float64Array(Ts.length).fill(1), p = s.slice();
    const direct = new Array<number>(s.length), rear = new Array<number>(s.length);
    for (let i = 0; i < tables.length; i += 2) {
        let peak = 0;
        for (let j = 0; j < s.length; j++) {
            direct[j] = .5 * (s[j]! * Ts[j]! + p[j]! * Tp[j]!);
            rear[j] = .5 * (s[j]! * Rs[j]! + p[j]! * Rp[j]!);
            peak = Math.max(peak, direct[j]!, rear[j]!);
            s[j] = s[j]! * roundTripS[j]!;
            p[j] = p[j]! * roundTripP[j]!;
        }
        // Keep the first pair even for a weak path. Bound the remaining power
        // over all untraced exits in the table to one part per million.
        if (i > 0 && peak * (tables.length - i) < 1e-6) return i;
        tables[i]!.set(color(direct), 3 * angle);
        tables[i + 1]!.set(color(rear), 3 * angle);
    }
    return tables.length;
}

export function plateBeams(face: AppearanceSpectrum, plate: AppearanceSpectrum, color: Integrate): PlateBeams {
    const size = face.series.length;
    const primary = new Float32Array(3 * size);
    const exits = Array.from({ length: plateExitLimit }, () => new Float32Array(primary.length));
    const counts = new Uint8Array(size);
    plate.series.forEach((row, i) => {
        primary.set(color(face.series[i]!.R), 3 * i);
        counts[i] = integrateExits(polarized(row, face.lambda.length), exits, i, color);
    });
    for (let i = 0; i < size - 1; i++) counts[i] = Math.max(counts[i]!, counts[i + 1]!);
    return { primary, exits, counts, transmission: exits[0]!, reflection: exits[1]! };
}
