import type { PulseAnalysisResult } from '../../../../backend/types/PulseAnalysisResult.js';
import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';
import { spectrumCentreField } from './pulseModel.js';

type Layer = { material?: string; thickness?: number };
type Design = { id?: string | number | null; frontLayers?: Layer[]; backLayers?: Layer[]; pulseSpectrum?: unknown } | null | undefined;
type RunKey = { design: object | null | undefined; env: string | null; requestKey: string | null };
type State = { side: string; order: number; gdd: number; tod: number; passes: number; source: string;
    result: (RunKey & { data: PulseAnalysisResult }) | null; stoppedFor: RunKey | null; centerWavelength: number; duration: number; bandwidth: number;
    theta: number; shape: string; target: string; pol: string; domain: string; timeAxis: string; showMaterialBands: boolean; showTable: boolean };

/** Side to show when a design is selected: whichever side carries the coating. */
function preferredSide(design: Design) {
    const count = (layers: Layer[] | undefined) => (layers || []).filter(layer => layer.material && (layer.thickness as number) > 0).length;
    return count(design?.frontLayers) === 0 && count(design?.backLayers) > 0 ? 'back' : 'front';
}

export const pulseSession = createWindowSession<State, Design>({
    ...sessionDefaults('pulseAnalysis'),
    // Front and Back each show one coating on its own, as in the GD/GDD window;
    // Whole part is the front coating, the substrate and the back coating, in
    // transmission.
    side: 'front',
    // Super-Gaussian order; 2 is the Gaussian.
    order: 2,
    // The input's own chirp, fs² and fs³, added to whichever spectrum it has.
    gdd: 0,
    tod: 0,
    passes: 1,
    // 'model' draws the spectrum from the shape; 'file' uses the measured or
    // typed spectrum the design holds (design.pulseSpectrum).
    source: 'model',
    // The last finished result and the run last stopped, each with the design
    // and request it belongs to, so a remount shows them rather than running
    // again (usePulseAnalysis.js).
    result: null,
    stoppedFor: null,
} as State, {
    id: 'pulseAnalysis',
    savable: registryKeys('pulseAnalysis') as (keyof State)[],
    // A design's own spectrum is taken about its own centroid, as Apply sets it.
    onDesignChange: (design, current) => {
        const centre = current.source === 'file' ? spectrumCentreField(design?.pulseSpectrum as Parameters<typeof spectrumCentreField>[0]) : NaN;
        return { side: preferredSide(design), ...(centre > 0 ? { centerWavelength: centre } : null) };
    },
    // Whole part is transmission through the part, so it has no reflection.
    normalize: state => (state.side === 'whole' && state.target !== 'T'
        ? { ...state, target: 'T' }
        : state),
});
