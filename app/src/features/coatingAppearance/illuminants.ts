import type { ColorIlluminant } from '../../backend/types/ColorIlluminant.js';
import { RANGE_MIN, RANGE_MAX } from '../../utils/physics/colorimetry/tables.js';
import { cieLampPower } from './cieLampSpectra.js';

const stepNm = 5;
export const appearanceWavelengths = Array.from({ length: (RANGE_MAX - RANGE_MIN) / stepNm + 1 },
    (_, i) => RANGE_MIN + i * stepNm);

export type LampIlluminant = keyof typeof cieLampPower;
export type StandardIlluminant = ColorIlluminant | LampIlluminant;
export type ImportedIlluminant = { name: string; power: readonly number[] };
export type AppearanceIlluminant = StandardIlluminant | ImportedIlluminant;

/** Source power at the nodes of the Appearance wavelength grid. */
export function appearanceSource(source: AppearanceIlluminant) {
    const power = typeof source === 'string' ? cieLampPower[source as LampIlluminant] : source.power;
    return power ? (nm: number) => power[(nm - RANGE_MIN) / stepNm]! : source as ColorIlluminant;
}
