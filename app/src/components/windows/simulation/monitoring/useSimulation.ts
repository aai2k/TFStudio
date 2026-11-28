import { useAnalysisJob } from '../../analysis/useAnalysisJob.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { simulationRequest, storedLayers } from './model.js';
import type { LayerResult, Settings, SimulationResult, Simulator } from './model.js';

declare const React: typeof import('react');
const { useRef } = React;
export type Completed = { source: SavedDesign; settings: Settings; layers: LayerResult[] };

export function useSimulation() {
    const job = useAnalysisJob<SimulationResult>('monitoring');
    const snapshot = useRef<Omit<Completed, 'layers'> | null>(null);
    const result = job.result?.layers && snapshot.current ? { ...snapshot.current, layers: job.result.layers } : null;
    const start = (source: SavedDesign, simulator: Simulator, settings: Settings) => {
        if (job.busy) return;
        snapshot.current = { source, settings };
        return job.start(simulationRequest(source, simulator, settings), storedLayers(source).length);
    };
    return { ...job, result, start };
}
