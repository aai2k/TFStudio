import { createWindowCopyResource, type CopyId } from '../../windowSession.js';
import { setWindowProgress, windowProgressOf } from '../../windowProgress.js';
import { runSurfaceSweep, type SurfaceResult, type SurfaceSpec } from './surfaceRunner.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

type Progress = { done: number; total: number };
type Status = { computing: boolean; progress: Progress | null };
type Inputs = { design: SavedDesign; specKey: string };
const idle: Status = { computing: false, progress: null };

export function createSurfaceJob(copyId: CopyId = null) {
    let active: { inputs: Inputs; controller: AbortController } | null = null;
    let status = idle;
    const listeners = new Set<() => void>();
    const source = Symbol('plot surface');
    const update = (next: Status) => {
        status = next;
        setWindowProgress(copyId, windowProgressOf(next.computing, next.progress), source);
        listeners.forEach(listener => listener());
    };
    const stop = () => {
        if (!active) return;
        active.controller.abort();
        active = null;
        update(idle);
    };
    const start = (inputs: Inputs, surfaceSpec: SurfaceSpec, setSurfaceResult: (result: SurfaceResult) => void) => {
        stop();
        const run = { inputs, controller: new AbortController() };
        active = run;
        update({ computing: true, progress: null });
        void runSurfaceSweep({
            surfaceSpec, design: inputs.design, setSurfaceResult,
            signal: run.controller.signal,
            isCurrent: () => active === run,
            setProgress: progress => {
                if (active === run) update({ computing: true, progress });
            },
            setComputing: () => {
                if (active === run) {
                    active = null;
                    update(idle);
                }
            },
        });
    };
    const invalidate = ({ design, specKey }: Inputs) => {
        if (active && (active.inputs.design !== design || active.inputs.specKey !== specKey)) stop();
    };
    return {
        start, stop, invalidate,
        getSnapshot: () => status,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
}

export const surfaceJobFor = createWindowCopyResource(createSurfaceJob, job => job.stop());
