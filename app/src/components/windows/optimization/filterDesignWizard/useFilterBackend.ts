import { useAnalysisEvaluation } from '../../analysis/useAnalysisEvaluation.js';
import { filterRequest } from './model.js';

import type { WizardParams, Setup } from './model.js';
declare const React: typeof import('react');
type View = { kind: string } & Record<string, unknown>;
const { useMemo } = React;

/**
 * The request every analysis of the wizard starts from, kept the same object until a field it reads
 * changes, so that a request is made once per change and not once per render.
 */
export function useFilterRequest(p: WizardParams) {
    return useMemo(() => filterRequest(p), [
        p.matH, p.matL, p.substrateMaterial, p.incidentMedium, p.lambda0_nm, p.passHalf_nm, p.stopHalf_nm,
        p.passLevel, p.stopLevel, p.oblique, p.aoi, p.holdPassbandDeg, p.pol,
    ]);
}

/**
 * What the first four steps show, from `filterSetup`: whether the materials absorb, the substrate's
 * index, the first material without an index at λ₀, the coupling order, the recommended cavities,
 * the (m, k) table, the target points and the bounds of the fields. Null until it is answered.
 */
export function useFilterSetup(p: WizardParams): Setup | null {
    const request = useFilterRequest(p);
    const payload = useMemo(() => ({ ...request, cavities: p.cavities }), [request, p.cavities]);
    return useAnalysisEvaluation(true, 'filterSetup', payload).data as Setup | null;
}

/**
 * The curve of a view from `filterCurve`, `{ x, transmittance, layers, layerCount, thicknessNm }`,
 * `{ empty: true }` for a view without layers, or null while there is nothing to show. `view` is
 * `{ kind: 'ideal' | 'prototype' | 'selected' | 'built', ... }`, null for nothing to draw; `aoi` the
 * angle at the finished filter in its incident medium, degrees.
 */
export function useFilterCurve(p: WizardParams, view: View | null, { aoi = 0, pol = 's', withTarget = false }: { aoi?: number; pol?: string; withTarget?: boolean } = {}) {
    const request = useFilterRequest(p);
    const viewKey = view ? JSON.stringify(view) : '';
    const payload = useMemo(
        () => (view ? { ...request, view, plot: { aoi, pol, withTarget } } : null),
        [request, viewKey, aoi, pol, withTarget],
    );
    const evaluated = useAnalysisEvaluation(!!payload, 'filterCurve', payload);
    return { curve: payload ? evaluated.data : null, failed: !!payload && !!evaluated.error };
}
