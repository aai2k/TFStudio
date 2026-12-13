import { useAnalysisEvaluation } from '../../components/windows/analysis/useAnalysisEvaluation.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import { buildAppearanceRequest, integrateAppearance, NoVisibleDataError } from './optics.js';
import type { SavedDesign } from '../../utils/io/newDesign.js';
import type { AppearanceBody, AppearanceIlluminant, AppearanceObserver, AppearanceOptics, AppearanceSpectrum } from './optics.js';

declare const React: typeof import('react');
const noExtra: readonly SavedDesign[] = [];

export function useAppearanceOptics(design: SavedDesign, illuminant: AppearanceIlluminant, observer: AppearanceObserver,
    extra: readonly SavedDesign[] = noExtra, options: { plateThicknessMm?: number; body?: AppearanceBody } = {}):
    { optics: AppearanceOptics | null; busy: boolean; error: string | NoVisibleDataError | null } {
    const { plateThicknessMm, body } = options;
    const revision = useCatalogRevision();
    const prepared = React.useMemo(() => {
        try { return { request: buildAppearanceRequest(design, extra, plateThicknessMm, body), error: null }; }
        catch (err) { return { request: null, error: err instanceof NoVisibleDataError ? err : String(err) }; }
    }, [design, extra, plateThicknessMm, body, revision]);
    const payload = prepared.request?.payload ?? null;
    const answer = useAnalysisEvaluation<AppearanceSpectrum[], typeof payload>(!!payload, 'opticalSpectra', payload);
    return React.useMemo(() => {
        const current = answer.payload === payload;
        const backendError = current ? answer.errorDetail || answer.error : null;
        const error = prepared.error || backendError;
        if (error || !prepared.request || !answer.data || !current) {
            return { optics: null, busy: !error, error };
        }
        try {
            return { optics: integrateAppearance(design, prepared.request, answer.data, illuminant, observer), busy: false, error: null };
        } catch (err) {
            return { optics: null, busy: false, error: err instanceof Error ? err.message : String(err) };
        }
    }, [prepared, answer.data, answer.payload, answer.error, answer.errorDetail, payload, design, illuminant, observer]);
}
