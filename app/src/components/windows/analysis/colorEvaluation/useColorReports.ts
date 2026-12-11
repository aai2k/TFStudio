/**
 * The colour Color Evaluation shows, computed in each environment its
 * Environment droplist names (chrome/environmentChoice.js), each from the
 * design that environment computes, in that environment's evaluation mode;
 * environment 1's is the design itself. The backend computes it.
 */
import { rangeMaterials } from '../../../../utils/materials/materialRange.js';
import { environmentViewKey, useEnvironmentChoice } from '../chrome/environmentChoice.js';
import { useAnalysisEvaluation } from '../useAnalysisEvaluation.js';
import { shownReports } from './colorModel.js';
import type { ReportEntry } from './colorModel.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

declare const React: typeof import('react');
type Options = { characteristic: string; pol: string; thetas: number[]; observer: string; illuminant: string; step: number; evalMode?: string };

const { useMemo } = React;

/**
 * `options` are the colour's own (characteristic, polarization, angles,
 * observer, illuminant and step), without the design. Returns
 * `{ environment, reports, materials, coneActive, busy, error }`: the
 * droplist's choice (useEnvironmentChoice), the reports the window shows
 * (shownReports), the materials its range notice reads, those of the sides
 * computed in every environment shown, whether the backend computes the colour
 * (always: the window words its failure as the analysis failing), whether it is
 * still at it, and what failed, or null.
 */
export function useColorReports(design: SavedDesign, options: Options) {
    const environment = useEnvironmentChoice(design, { overlay: true });
    const { views, every } = environment;
    const designs = useMemo(() => views.map(view => view.design), [views]);
    const evalModes = useMemo(() => views.map(view => view.mode), [views]);
    const materials = useMemo(
        () => views.flatMap(view => rangeMaterials(view.design, view.mode)), [views]);
    const viewKey = environmentViewKey(every, views);
    const payload = useMemo(() => ({ designs, options, evalModes, viewKey }), [designs, options, evalModes, viewKey]);
    const result = useAnalysisEvaluation<ReportEntry[][], typeof payload>(true, 'colorReports', payload);
    const compatible = result.payload?.viewKey === viewKey;
    const data = compatible && result.data?.length === views.length ? result.data : null;
    const reports = useMemo(() => shownReports(data, every, views), [data, every, views]);
    return {
        environment, reports, materials, coneActive: true, current: result.payload === payload,
        displayedOptions: reports && result.payload ? result.payload.options : options,
        busy: !compatible || result.busy,
        error: result.error,
    };
}
