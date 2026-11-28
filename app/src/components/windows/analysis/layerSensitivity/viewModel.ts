import { editorLayerNumber } from '../../../../utils/misc/layerNumbers.ts';
import type { SensitivityLayer } from '../../../../backend/types/SensitivityLayer.js';

export type SensitivityRow = SensitivityLayer;
type Layer = { thickness?: number | null };
export type SensitivityDesign = { surfaceMode?: string; frontLayers?: Layer[]; backLayers?: Layer[] };

export function displayLayerNumber(row: Pick<SensitivityRow, 'side' | 'layerIndex'>, frontCount: number) {
    return editorLayerNumber(row.side, frontCount, row.layerIndex);
}

export function displayLayerLabel(row: Pick<SensitivityRow, 'side' | 'layerIndex'>, frontCount: number) {
    return (row.side === 'back' ? 'B' : 'F') + displayLayerNumber(row, frontCount);
}

export function orderSubstrateFirst<Row extends Pick<SensitivityRow, 'side' | 'layerIndex'>>(rows: readonly Row[], frontCount: number) {
    return [...rows].sort((a, b) => {
        if (a.side !== b.side) return a.side === 'back' ? 1 : -1;
        return displayLayerNumber(a, frontCount) - displayLayerNumber(b, frontCount);
    });
}

export function rankSensitivityRows<Row extends Pick<SensitivityRow, 'deltaMFAbs'>>(rows: readonly Row[]) {
    const ranked = rows.map((row, index) => ({ ...row, _orig: index, rank: 0 }));
    ranked.sort((a, b) => Number(b.deltaMFAbs) - Number(a.deltaMFAbs));
    ranked.forEach((row, index) => { row.rank = index + 1; });
    ranked.sort((a, b) => a._orig - b._orig);
    return ranked;
}

export function hasSensitivityLayers(design: SensitivityDesign | null | undefined) {
    const surfaceMode = design?.surfaceMode || 'front_only';
    const hasFront = !!design?.frontLayers?.length;
    const hasBack = !!design?.backLayers?.length;
    if (surfaceMode === 'back_only') return hasBack;
    if (surfaceMode === 'both_independent') return hasFront || hasBack;
    return hasFront;
}

export function buildSpecDesigns<Design extends SensitivityDesign>(design: Design | null | undefined, mode: string, relPct: number, absDeltaNm: number) {
    if (!design) return [];
    const perturb = (sign: number) => {
        const perturbLayer = (layer: Layer) => {
            const thickness = layer.thickness || 0;
            const nextThickness = mode === 'absolute'
                ? Math.max(0, thickness + sign * absDeltaNm)
                : Math.max(0, thickness * (1 + sign * relPct / 100));
            return { ...layer, thickness: nextThickness };
        };
        return {
            ...design,
            frontLayers: (design.frontLayers || []).map(perturbLayer),
            backLayers: (design.backLayers || []).map(perturbLayer),
        };
    };
    return [perturb(1), perturb(-1)];
}

export function buildSensitivityViewModel<Row extends SensitivityRow>(design: SensitivityDesign | null | undefined, result: { rows?: Row[] } | null | undefined) {
    const rows = result?.rows || [];
    const frontCount = design?.frontLayers?.length || 0;
    return {
        rows,
        frontCount,
        orderedRows: orderSubstrateFirst(rows, frontCount),
        peakRank1: rows.reduce<Row | null>(
            (peak, row) => Number(row.deltaMFAbs) > (peak?.deltaMFAbs ?? -1) ? row : peak,
            null,
        ),
    };
}
