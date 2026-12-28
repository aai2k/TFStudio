import { beforeEach, expect, it, vi } from 'vitest';
import type { SynthesisEvent } from '../../backend/types/SynthesisEvent';
import { computePareto, optimizedLayerCount } from '../../components/windows/optimization/synthesisShared/synthesisMath.js';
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
    ['front_only', 21], ['back_only', 29], ['symmetric', 21], ['both_independent', 50],
] as const)('counts the optimized layers for %s', (surfaceMode, expected) => {
    expect(optimizedLayerCount({ surfaceMode, frontLayers: Array(21), backLayers: Array(29) })).toBe(expected);
});

it.each([
    ['Needle Automatic', runNeedle],
    ['Gradual Evolution', runGradualEvolution],
] as const)('%s ranks both independent coatings by their combined layer count', async (name, run) => {
    const design = { surfaceMode: 'both_independent' as const, frontLayers: [], backLayers: [] };
    const pool = [{ id: 'TiO2', name: 'TiO2', mat: getMaterial('TiO2') }];
    const record = vi.fn();
    const onProgress = vi.fn();
    const done = run(design, [{ id: 'r', type: 'R', enabled: true }], { pool }, {
        onGeneration: record, onRow: record, onProgress,
    });
    await vi.waitFor(() => expect(backend.listener).toBeTypeOf('function'));
    const emit = backend.listener!;
    const layer = { id: null, material: 'TiO2', thicknessNm: 25, locked: false };
    for (const [number, side, back, merit] of [[1, 'back', 24, 0.02], [2, 'front', 27, 0.01]] as const) {
        const row = {
            number, side, merit, layerCount: side === 'front' ? 21 : back,
            frontLayers: Array(21).fill(layer), backLayers: Array(back).fill(layer),
            inserted: 'TiO2', opticalMerit: merit, dMerit: null, totalNm: 25 * (21 + back),
        };
        if (name === 'Needle Automatic') {
            emit({ kind: 'generation', run: 10, generation: { ...row, rescued: false, closing: false } });
        } else {
            emit({ kind: 'reported', run: 10, frontLayers: row.frontLayers, backLayers: row.backLayers,
                merit, opticalMerit: merit, bestMerit: merit, bestOpticalMerit: merit, layerCount: null, steps: null });
            emit({ kind: 'row', run: 10, row: { ...row, id: number, kind: 'needle' },
                replacesLast: false, layerCount: row.layerCount, bestMerit: merit, opticalMerit: merit });
        }
    }
    emit({ kind: 'finished', run: 10, completed: true, end: 'target', merit: 0.01, opticalMerit: 0.01,
        frontLayers: [], backLayers: [], steps: null, error: null });
    await done;
    const top = computePareto(record.mock.calls.map(([row]) => row));
    expect(top.map(row => row.layerCount)).toEqual([45, 48]);
    if (name === 'Gradual Evolution') {
        expect(record.mock.calls[1]![1].layerCount).toBe(48);
        expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ layerCount: 48 }));
    }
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
