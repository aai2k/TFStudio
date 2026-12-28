import { beforeEach, expect, it, vi } from 'vitest';
import type { SynthesisEvent } from '../../backend/types/SynthesisEvent';
import { runGradualEvolution } from '../gradualEvolution/runGradualEvolution.js';
import { getMaterial } from '../materials/materialDatabase.js';
import { runNeedle } from '../needle/runNeedle.js';
import { runStructural } from '../structural/runStructural.js';

const backend = vi.hoisted(() => ({
    listener: null as ((event: SynthesisEvent) => void) | null,
    start: vi.fn(async () => 10),
}));

vi.mock('../../backend/index.ts', () => ({
    onSynthesis: async (listener: typeof backend.listener) => {
        backend.listener = listener;
        return () => { backend.listener = null; };
    },
    startGradual: backend.start,
    startNeedle: backend.start,
    startStructural: backend.start,
    stopSynthesis: vi.fn(),
}));

beforeEach(() => {
    backend.listener = null;
    backend.start.mockClear();
});

it.each([
    ['Needle Automatic', runNeedle],
    ['Gradual Evolution', runGradualEvolution],
    ['Structural Optimizer', runStructural],
] as const)('%s skips native startup if stopped while subscribing', async (_name, run) => {
    const controller = new AbortController();
    const design = { frontLayers: [{ id: 'start', material: 'MgF2', thickness: 100 }] };
    const rows = [{ id: 'r', type: 'R', enabled: true }];
    const pool = [{ id: 'TiO2', name: 'TiO2', mat: getMaterial('TiO2') }];
    const result = run(design, rows, { pool }, { signal: controller.signal });
    expect(backend.listener).toBeTypeOf('function');
    controller.abort();
    await expect(result).resolves.toMatchObject({ completed: false, stopReason: 'stopped' });
    expect(backend.start).not.toHaveBeenCalled();
    expect(backend.listener).toBeNull();
});

it.each([
    ['Needle Automatic', runNeedle],
    ['Gradual Evolution', runGradualEvolution],
] as const)('%s shows candidate layers and merit while the run is pending', async (_name, run) => {
    const design = { frontLayers: [{ id: 'start', material: 'MgF2', thickness: 100 }] };
    const rows = [{ id: 'r', type: 'R', enabled: true }];
    const pool = [{ id: 'TiO2', name: 'TiO2', mat: getMaterial('TiO2') }];
    const onProgress = vi.fn();
    const onStart = vi.fn();
    const finished = vi.fn();
    const done = run(design, rows, { pool }, { onProgress, onStart }).then(finished);
    await vi.waitFor(() => expect(backend.listener).toBeTypeOf('function'));
    backend.listener!({ kind: 'started', run: 10 });
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());

    const layer = { id: 'candidate', material: 'TiO2', thicknessNm: 25, locked: false };
    backend.listener!({
        kind: 'candidatePreview', run: 9, frontLayers: [layer], backLayers: [], merit: 0.3, opticalMerit: 0.1,
    });
    expect(onProgress).toHaveBeenCalledOnce();
    backend.listener!({
        kind: 'candidatePreview', run: 10, frontLayers: [layer], backLayers: [], merit: 0.2, opticalMerit: 0.1,
    });
    expect(onProgress).toHaveBeenLastCalledWith({ live: {
        frontLayers: [{ id: 'candidate', material: 'TiO2', thickness: 25, locked: false }],
        backLayers: [], mf: 0.2, omf: 0.1,
    } });
    expect(finished).not.toHaveBeenCalled();

    backend.listener!({
        kind: 'finished', run: 10, completed: true, end: 'target', merit: 0.03, opticalMerit: 0.02,
        frontLayers: [{ ...layer, id: 'winner', thicknessNm: 20 }], backLayers: [], steps: null, error: null,
    });
    await done;
    expect(finished).toHaveBeenCalledWith(expect.objectContaining({
        mf: 0.03, frontLayers: [expect.objectContaining({ id: 'winner', thickness: 20 })],
    }));
    expect(backend.listener).toBeNull();
});
