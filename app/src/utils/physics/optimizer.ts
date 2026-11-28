/**
 * The part of the optimizer module that describes merit rows and layers: what a row is, its
 * domains and defaults, and the pure edits of a layer list. Scoring a merit function, refining
 * and synthesis run in Rust, so what evaluates is not here.
 *
 * Reference: H.A. Macleod, Thin-Film Optical Filters, 5th ed.
 */

export * from './optimizer/operandModel.js';
export * from './optimizer/measuredCurveOperand.js';
export * from './optimizer/operandDomains.js';
export * from './optimizer/filterCatalog.js';
export { makeConeSpec, coneIsActive } from './optimizer/coneAngle/spec.js';
export * from './optimizer/extremumGrid.js';
export * from './optimizer/sampling.js';
export * from './optimizer/wavelengthSpan.js';
export * from './optimizer/layerOps.js';
export * from './optimizer/consolidate.js';
export * from './optimizer/rowNotes.js';
export { resolveScanSide } from './optimizer/scanners/sides.ts';
export * from './evalMode.js';

// The back stack a design is evaluated with: in the symmetric surface mode the front stack
// mirrored, which leaves whatever `backLayers` holds unread, otherwise its own. After
// `effectiveBackLayers` of evalCore/evalContext.js of the JavaScript app.
export function effectiveBackLayers<L>(design: { surfaceMode?: string | null; frontLayers?: L[] | null; backLayers?: L[] | null } | null | undefined) {
    const front = design?.frontLayers || [];
    return (design?.surfaceMode || 'front_only') === 'symmetric'
        ? [...front].reverse()
        : (design?.backLayers || []);
}

// A degree value folded into (-180, 180], so a difference between two angles is taken the short
// way round the circle. After `_normalizeDegrees` of evalCore/angles.js of the JavaScript app.
export function _normalizeDegrees(value: number) {
    return ((value + 180) % 360 + 360) % 360 - 180;
}
