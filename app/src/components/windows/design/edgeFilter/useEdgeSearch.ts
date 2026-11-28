import { useAnalysisJob } from '../../analysis/useAnalysisJob.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

export type EdgeOptions = { pass: 'short' | 'long'; edge: number; angle: number; a: string; b: string; incident: string;
    lower: number; upper: number; step: number; periods: number };
export type EdgeSolution = { outer: 'A' | 'B'; a: number; b: number; c: number | null;
    zoneS: number | null; zoneP: number | null; passWidth: number | null; formula: string };
export type EdgeReport = { indices: { a: number; b: number }; absorbing: string[]; solutions: EdgeSolution[]; stopped: boolean };

export function useEdgeSearch() {
    const job = useAnalysisJob<EdgeReport>('edgeSearch');
    return { ...job, report: job.result, start: (design: SavedDesign, options: EdgeOptions) => job.start({ design, options }) };
}
