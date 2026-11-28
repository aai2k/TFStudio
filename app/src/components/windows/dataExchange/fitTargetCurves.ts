/**
 * Fit targets whose curve is not on the design, and the curves rebuilt from them.
 *
 * A merit function saved as a preset carries its measured blocks but not the
 * curves they were generated from, so loading one into another design leaves
 * blocks that still score correctly, from their own snapshot, with nothing in
 * the curve list to look at. Deleting a curve and keeping its block does the
 * same. Each block holds everything a curve needs, so it can be given back.
 *
 * A photometric block goes back to the spectrum list and an ellipsometric one
 * to the Ψ/Δ list. Each import window names the list it owns and which blocks
 * belong to it.
 */
import { makeMeasuredCurve, X_UNITS } from '../../../utils/io/spectrumTable.js';
import { fractionFromLog, isMeasuredCurve } from '../../../utils/physics/optimizer.js';
import type { SavedMeritOperand } from '../../../utils/io/newDesign.js';
type Curve = ReturnType<typeof makeMeasuredCurve>;
type Block = SavedMeritOperand & { sampleLambdas?: number[]; sampleTargets?: number[]; curveId?: string | null; curveName?: string; quantity?: string; aoi?: number; pol?: string; side?: string; deltaConvention?: string };
type Design = { meritOperands?: Block[] | null; measuredCurves?: Curve[] | null; measuredEllipsometry?: Curve[] | null } | null | undefined;
type ListKey = 'measuredCurves' | 'measuredEllipsometry';

/** Fit blocks that belong to `listKey` and whose curve is not in that list. */
export function orphanFitBlocksIn(design: unknown, listKey: ListKey, belongs: (operand: Block) => boolean) {
    const source = design as Design;
    const known = new Set<string | null | undefined>((source?.[listKey] || []).map(curve => curve.id));
    return (source?.meritOperands || []).filter(
        operand => isMeasuredCurve(operand.type)
            && belongs(operand)
            && operand.sampleLambdas?.length
            && !known.has(operand.curveId),
    );
}

/**
 * The curve a fit block was generated from, rebuilt from its snapshot. A block
 * fitted in dB gives back the transmittance curve its points stand for.
 */
export function curveFromFitBlock(block: Block) {
    const inDb = block.quantity === 'TDB';
    return makeMeasuredCurve({
        name: block.curveName || 'Measured curve',
        x: block.sampleLambdas!,
        xUnit: X_UNITS.NM,
        y: inDb ? block.sampleTargets!.map(value => fractionFromLog('dB', value)) : block.sampleTargets!,
        quantity: inDb ? 'T' : (block.quantity || 'R'),
        aoi: block.aoi ?? 0,
        pol: block.pol || 'avg',
        // Whatever the block states, which is a face for an ellipsometric block
        // and nothing for a spectrum.
        side: block.side,
        deltaConvention: block.deltaConvention,
        source: 'fit target',
    });
}

/**
 * Restore the curves for every orphaned block of `listKey`, and point each
 * block at the curve it now has, so restoring twice cannot make a second copy.
 */
export function restoredFitCurvesIn<K extends ListKey>(design: unknown, listKey: K, belongs: (operand: Block) => boolean): (Record<K, Curve[]> & { meritOperands: Block[] }) | null {
    const orphans = orphanFitBlocksIn(design, listKey, belongs);
    if (!orphans.length) return null;
    const curveByBlockId = new Map(orphans.map(block => [block.id, curveFromFitBlock(block)]));
    const source = design as NonNullable<Design>;
    return {
        [listKey]: [...(source[listKey] || []), ...curveByBlockId.values()],
        meritOperands: (source.meritOperands || []).map(operand => (
            curveByBlockId.has(operand.id)
                ? { ...operand, curveId: curveByBlockId.get(operand.id)!.id }
                : operand
        )),
    } as Record<K, Curve[]> & { meritOperands: Block[] };
}
