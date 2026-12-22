import { measuredCurveData } from '../../../../utils/io/spectrumTable.js';
import { isEllipsometricMeasuredCurve } from '../../../../utils/physics/optimizer.js';
import { convertDeltaConvention } from '../../../../utils/physics/thinFilmMath.js';
import { orderedFitSamples } from '../fitSamples.js';
import type { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import type { SavedMeritOperand } from '../../../../utils/io/newDesign.js';

type Curve = ReturnType<typeof makeMeasuredCurve>;
type Layer = { material?: string | null; thickness?: number | null };
type Operand = SavedMeritOperand & { curveId?: string; curveName?: string;
    side?: string; quantity?: string; aoi?: number | null; sampleLambdas?: number[]; sampleTargets?: number[]; deltaConvention?: string };
export type Design = { id?: string | number | null; referenceWavelength?: number; frontLayers?: Layer[]; backLayers?: Layer[];
    measuredEllipsometry?: Curve[] | null; meritOperands?: SavedMeritOperand[] | null } | null | undefined;
type View = { mode: string; side: string; showPsi: boolean; showDelta: boolean; deltaConvention: string };
type OverlayInput = { id?: string | number | null; name: string; color?: string | null; aoi?: number | null; quantity?: string;
    x: number[]; y: number[]; from?: string; to: string; fitTarget?: boolean };

// One drawn measurement. Δ is moved from the convention it was written in into
// the one the plot is showing; Ψ is a magnitude ratio and is the same in either.
function overlay({ id, name, color, aoi, quantity, x, y, from, to, fitTarget = false }: OverlayInput) {
    const psi = quantity === 'PSI';
    return {
        id, name, color, aoi: aoi ?? 0, psi, x, fitTarget,
        y: psi ? y : convertDeltaConvention(y, from || 'azzam', to),
    };
}

/**
 * The measured Ψ/Δ this plot should draw over the calculated curves.
 *
 * Only in the spectral sweep: a measured curve runs against wavelength, and the
 * angular sweep's x axis is angle of incidence, so there is nothing to plot it
 * against. A curve is drawn on the side it was measured on, and only while the
 * axis it belongs to is on screen.
 *
 * A fit target carries a snapshot of the curve it was made from and is drawn
 * from that snapshot when the curve itself is not on the plot, the way a
 * measured spectrum's target is on Optical Evaluation: a merit function loaded
 * from a preset carries the target but not the curve. While the curve is drawn
 * the target is not, or the same measurement would appear twice.
 */
export function measuredEllipsometryOverlays(design: Design, view: View, names?: { unnamedCurve?: string }) {
    const { mode, side, showPsi, showDelta, deltaConvention } = view;
    if (mode !== 'spectral') return [];
    const onSide = (item: { side?: string | null }) => (item.side || 'front') === (side || 'front');
    const onAxis = (item: { quantity?: string | null }) => (item.quantity === 'PSI' ? showPsi : showDelta);
    const visible = (curve: Curve) => curve?.visible !== false && (curve?.x?.length ?? 0) > 0;
    const drawn = (design?.measuredEllipsometry || [])
        .filter(curve => visible(curve) && onSide(curve) && onAxis(curve));
    const drawnIds = new Set<unknown>(drawn.map(curve => curve.id));
    const curves = drawn.map((curve) => {
        const data = measuredCurveData(curve);
        return overlay({
            id: curve.id, name: curve.name, color: curve.color, aoi: curve.aoi,
            quantity: curve.quantity, x: data.x, y: data.y,
            from: curve.deltaConvention, to: deltaConvention,
        });
    });
    const snapshot = (op: Operand) => op.enabled !== false && isEllipsometricMeasuredCurve(op)
        && (op.sampleLambdas?.length ?? 0) > 0 && op.sampleLambdas?.length === op.sampleTargets?.length;
    const orphaned = (op: Operand) => !drawnIds.has(op.curveId!) && onSide(op) && onAxis(op);
    const targets = (design?.meritOperands || [])
        .map(op => op as Operand)
        .filter(op => snapshot(op) && orphaned(op))
        .map(op => overlay({
            id: op.id, name: op.curveName || names?.unnamedCurve || '', color: null,
            aoi: op.aoi, quantity: op.quantity, ...orderedFitSamples(op.sampleLambdas!, op.sampleTargets!),
            from: op.deltaConvention, to: deltaConvention, fitTarget: true,
        }));
    return [...curves, ...targets];
}

export function sideHasLayers(design: NonNullable<Design>, side: string) {
    const layers = side === 'back' ? (design.backLayers || []) : (design.frontLayers || []);
    return layers.some(layer => layer.material && layer.thickness! > 0);
}

export function sideSummary(design: NonNullable<Design>, side: string) {
    const sideLayers = side === 'back' ? (design.backLayers || []) : (design.frontLayers || []);
    const validLayers = sideLayers.filter(layer => layer.material && layer.thickness! > 0);
    return {
        validLayers,
        totalThickness: validLayers.reduce((sum, layer) => sum + layer.thickness!, 0),
    };
}
