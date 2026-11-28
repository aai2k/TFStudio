/**
 * Complex admittance locus model.
 *
 * Theory: Macleod, Thin-Film Optical Filters, 5th ed., chapter 3, Admittance
 * Loci (Figures 3.1 and 3.2). The loci are computed by the backend; the
 * displayed imaginary admittance is conjugated to preserve Macleod's diagram
 * orientation. What is here is what the window needs to colour and name the
 * layers and to read a boundary's reflection coefficient.
 */

import { ANALYSIS_DEFAULTS, paletteColors } from '../../../../constants/analysisDefaults.js';
import type { SavedDesign, SavedLayer } from '../../../../utils/io/newDesign.js';
type Complex = [number, number];

function cadd([ar, ai]: Complex, [br, bi]: Complex): Complex { return [ar + br, ai + bi]; }
function csub([ar, ai]: Complex, [br, bi]: Complex): Complex { return [ar - br, ai - bi]; }
function cdiv([ar, ai]: Complex, [br, bi]: Complex): Complex {
    const d = br * br + bi * bi || 1e-300;
    return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d];
}

const MAT_PALETTE = paletteColors(ANALYSIS_DEFAULTS.admittanceDiagram.colors, 'mat');

/**
 * Assign a colour to each distinct material in the stack, in order of first
 * appearance, cycling once the palette runs out.
 *
 * @param {object[]} layers
 * @param {string[]} [palette] configured palette; factory defaults when absent
 */
export function buildMatColorMap(layers: SavedLayer[], palette: string[] = MAT_PALETTE) {
    const map: Record<string, string | undefined> = {};
    let idx = 0;
    for (const l of layers) {
        if (l.material && !map[l.material]) {
            map[l.material] = palette[idx % palette.length];
            idx++;
        }
    }
    return map;
}

export function reflectionCoefficient(Y: Complex, eta0: Complex) {
    return cdiv(csub(eta0, Y), cadd(eta0, Y));
}

export function sideStackLayers(design: SavedDesign, side: string) {
    const layers = side === 'back' ? (design.backLayers || []) : (design.frontLayers || []);
    return side === 'back' ? [...layers].reverse() : layers;
}

export function sideHasLayers(design: SavedDesign | null | undefined, side: string) {
    return side === 'back'
        ? !!(design?.backLayers?.length)
        : !!(design?.frontLayers?.length);
}
