import type { ColorIlluminant } from '../../backend/types/ColorIlluminant.js';
import { RANGE_MIN, RANGE_MAX } from '../../utils/physics/colorimetry/tables.js';
/*!
 * @license CC-BY-SA-4.0, https://creativecommons.org/licenses/by-sa/4.0/
 * CIE 2018, Relative spectral power distributions of illuminants representing typical
 * fluorescent lamps (https://doi.org/10.25039/CIE.DS.54hy6srn) and LED lamps
 * (https://doi.org/10.25039/CIE.DS.dhcw57sd).
 * cieLampSpectra.json contains selected columns, unchanged, 380 to 780 nm at 1 nm intervals.
 */
import cieLampPower from './cieLampSpectra.json';

// Sample the coating itself finely enough for the color integral. A 5 nm
// grid aliases rapid spectral oscillations into bands as the view rotates.
const stepNm = 1;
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
