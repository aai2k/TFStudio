import type { useDesign } from '../../../../state/DesignContext.js';
import type { RangeMaterial } from '../../../../utils/materials/materialRange.js';

declare const React: typeof import('react');
type Design = ReturnType<typeof useDesign>['design'];
export type DispersionValue = { wavelengthNm: number; valid: boolean; phaseRad?: number | null; gdFs?: number | null; gddFs2?: number | null; todFs3?: number | null; groupIndex?: number | null; outsideRange?: boolean; reasonCode?: string; material?: string | null; maximumThicknessMm?: number | null };
export type DispersionSpectrum = { lambda: number[]; values: DispersionValue[]; invalid: DispersionValue[]; materialName: string; knotSamples: ({ index: number } & Record<string, number | (number | null)[] | undefined>)[]; phaseContinuousOrder: number };

import { embedDesignMaterials, resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';

const { useMemo } = React;

/**
 * The material Material Dispersion plots, or `missing` when it resolves
 * nowhere.
 *
 * The picker offers the open design's own materials, including definitions that
 * travelled inside a .tfs and exist in no local catalog, so the id is resolved
 * through the design. It is resolved again on every catalog change: the picked
 * material is usually not in the design, so editing or deleting it in the
 * Material Editor changes nothing the design would pass on.
 *
 */
export function useDispersionMaterial(design: Design, materialId: string): { material: RangeMaterial | null; missing: boolean } {
    const catalogRevision = useCatalogRevision();
    return useMemo(() => {
        const resolved = resolveDesignMaterial(design, materialId);
        return resolved.status === 'missing'
            ? { material: null, missing: true }
            : { material: resolved.material, missing: false };
    }, [design, materialId, catalogRevision]);
}

/**
 * The dispersion of a slab `thicknessMm` thick of `material` (the one `materialId` names, which
 * `useDispersionMaterial` resolved) from `start` to `end` nm, from the backend; null without a
 * material and while it computes. The backend reads the material from a design that carries it,
 * the open design's own copy of it first, as it is resolved here.
 */
export function useDispersionSpectrum(design: Design, materialId: string, material: RangeMaterial | null, start: number, end: number, thicknessMm: number) {
    const payload = useMemo(() => ({
        design: embedDesignMaterials({
            name: 'material', incidentMedium: 'Air', exitMedium: 'Air',
            substrate: { material: materialId, thickness: 1 },
            frontLayers: [], backLayers: [], materials: design?.materials,
        }),
        materialId, start, end, thicknessMm,
    }), [design?.materials, materialId, start, end, thicknessMm, material]);
    const { data } = useAnalysisEvaluation<DispersionSpectrum>(Boolean(material), 'materialDispersion', payload);
    return material ? data : null;
}
