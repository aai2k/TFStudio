import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import type { ErrorAnalysisSession } from './monteCarloTypes.js';

// A run takes seconds to minutes, so the result is kept beside the settings that
// produced it and survives a dock or a tab switch. Slots are per design: coming
// back to a design shows the run it already had rather than an empty window.
//
// Everything a run is set up with comes from the analysis registry, so Settings
// edits the same values the window opens with. The seed is the exception: it
// belongs to one design's runs rather than being a default, so it is kept here
// and never saved. Empty means the next run draws a fresh one.
export const errorAnalysisSession = createWindowSession<ErrorAnalysisSession, SavedDesign | null | undefined>({
    ...sessionDefaults('errorAnalysis') as Omit<ErrorAnalysisSession, 'seed' | 'result'>,
    fieldWavelength: null,
    fieldAxisReference: null,
    delayReference: null,
    delayYMin: null,
    delayYMax: null,
    seed: null,
    result: null,
}, {
    scope: 'design',
    id: 'errorAnalysis',
    savable: registryKeys('errorAnalysis') as (keyof ErrorAnalysisSession)[],
});
