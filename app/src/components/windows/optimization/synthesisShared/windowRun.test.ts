import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import * as backend from '../../../../backend/index.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider, makeDefaultDesign, useDesign } from '../../../../state/DesignContext.js';
import { renderDesignHook } from '../../../../test/renderDesignHook.js';
import { initCatalogs, notifyCatalogsChanged } from '../../../../utils/materials/catalogManager.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { useGradualEvolution } from '../gradualEvolution/useGradualEvolution.js';
import { useNeedleVariation } from '../needleVariation/useNeedleVariation.js';
import { useStructuralOptimizer } from '../structuralOptimizer/useStructuralOptimizer.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const windows = [
    { name: 'Needle', useWindow: () => useNeedleVariation(en) },
    { name: 'Gradual Evolution', useWindow: () => {
        const state = useGradualEvolution({ ...useDesign(), t: en });
        return { ...state, running: state.phase !== 'idle' };
    } },
    { name: 'Structural', useWindow: () => useStructuralOptimizer({ ...useDesign(), t: en }) },
];

function design(thickness: number) {
    return {
        ...makeDefaultDesign(), frontLayers: [{ id: 'film', material: 'MgF2', thickness }],
        meritOperands: [{ id: 'target', type: 'R', enabled: true }],
    };
}

function mockSynthesis() {
    const start = vi.fn(async () => 1);
    vi.spyOn(backend, 'startNeedle').mockImplementation(start);
    vi.spyOn(backend, 'startGradual').mockImplementation(start);
    vi.spyOn(backend, 'startStructural').mockImplementation(start);
    const stop = vi.spyOn(backend, 'stopSynthesis').mockResolvedValue(true);
    const unlisten = vi.fn();
    const listen = vi.spyOn(backend, 'onSynthesis').mockResolvedValue(unlisten);
    return { start, stop, unlisten, listen };
}

function mount(useWindow: typeof windows[number]['useWindow']) {
    const first = design(101), second = design(202);
    const designs: Record<string, SavedDesign> = { [first.id]: first, [second.id]: second };
    let activeDesignId = first.id;
    const onDesignChange = vi.fn((id: string, value: SavedDesign) => { designs[id] = value; });
    const onCheckpoint = vi.fn();
    const { start, stop, unlisten, listen } = mockSynthesis();
    const { result, rerender, unmount } = renderHook(() => {
        const { design, updateDesign, isOptimizing } = useDesign();
        return { ...useWindow(), design, updateDesign, optimizing: isOptimizing };
    }, {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignProvider, {
            designs, activeDesignId, onDesignChange, onCheckpoint, getDesignState: () => ({ activeDesignId, designs }),
        }, children),
    });
    const switchDesign = () => { activeDesignId = activeDesignId === first.id ? second.id : first.id; rerender(); };
    const closeDesign = () => { delete designs[first.id]; switchDesign(); };
    const send = (event: backend.SynthesisEvent) => listen.mock.lastCall![0](event);
    const started = (run = 1) => act(() => send({ kind: 'started', run }));
    return { result, switchDesign, closeDesign, rerender, unmount, started, start, stop, send, unlisten, onDesignChange, onCheckpoint };
}

async function runningWindow(useWindow: typeof windows[number]['useWindow']) {
    const run = mount(useWindow);
    await act(async () => run.result.current.runOpt());
    run.started();
    return run;
}

it.each(windows)('$name accepts one Run and allows Stop before the solver starts', async ({ useWindow }) => {
    const { result, start, stop, started, unlisten, onCheckpoint, onDesignChange } = mount(useWindow);
    await act(async () => {
        result.current.runOpt();
        result.current.runOpt();
    });
    expect(start).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ running: true, optimizing: true, canReset: false });
    await act(async () => result.current.stopOpt());
    started();
    expect(stop).toHaveBeenCalledWith(1);
    expect(unlisten).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ running: false, optimizing: false, canReset: false });
    expect(onCheckpoint).not.toHaveBeenCalled();
    expect(onDesignChange).not.toHaveBeenCalled();
});

it.each(windows)('$name unlocks after rejection without opening a run block', async ({ useWindow }) => {
    const { result, start, onCheckpoint, unlisten } = mount(useWindow);
    start.mockRejectedValueOnce(new Error('Invalid settings'));
    await act(async () => result.current.runOpt());
    expect(result.current).toMatchObject({ running: false, optimizing: false, canReset: false, statusMsg: 'Invalid settings' });
    expect(onCheckpoint).not.toHaveBeenCalled();
    expect(unlisten).toHaveBeenCalledOnce();
    await act(async () => result.current.runOpt());
    expect(start).toHaveBeenCalledTimes(2);
    expect(result.current.running).toBe(true);
});

it.each(windows)('$name stops on design switch without writing the old layers to the new design', async ({ useWindow }) => {
    const { result, stop, switchDesign, onCheckpoint, onDesignChange } = await runningWindow(useWindow);
    expect(onCheckpoint).toHaveBeenCalledOnce();
    switchDesign();
    expect(stop).toHaveBeenCalledWith(1);
    expect(onDesignChange).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ running: false, optimizing: false, canReset: false });
});

it.each(windows)('$name ignores a cancelled startup reply after an immediate restart', async ({ useWindow }) => {
    const { result, start, stop, started, unlisten, onCheckpoint } = mount(useWindow);
    let reply!: (run: number) => void;
    start.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    await act(async () => result.current.runOpt());
    started(2);
    await act(async () => {
        result.current.stopOpt();
        result.current.runOpt();
        reply(2);
    });
    expect(stop).toHaveBeenCalledExactlyOnceWith(2);
    expect(unlisten).toHaveBeenCalledOnce();
    expect(onCheckpoint).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ running: true, optimizing: true });
    started();
    expect(onCheckpoint).toHaveBeenCalledOnce();
});

function finishedEvent(name: string): backend.SynthesisEvent {
    const answer = {
        run: 1, completed: true, end: 'target', merit: 0.02, opticalMerit: 0.01, error: null,
        frontLayers: [{ id: 'film', material: 'MgF2', thicknessNm: 88, locked: false }], backLayers: [],
    };
    return name === 'Structural'
        ? { ...answer, kind: 'structuralFinished', iterations: 3, reheats: 0, seed: 1, patience: null }
        : { ...answer, kind: 'finished', steps: null };
}

it.each(windows)('$name applies the final layers once and keeps them through a cancelled retry', async ({ name, useWindow }) => {
    const { result, send, unlisten, onCheckpoint, onDesignChange } = await runningWindow(useWindow);
    await act(async () => send(finishedEvent(name)));
    expect(unlisten).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ running: false, optimizing: false, canReset: true, mf: 0.02 });
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]!.thickness).toBe(88);
    await act(async () => result.current.runOpt());
    await act(async () => result.current.stopOpt());
    expect(onDesignChange).toHaveBeenCalledOnce();
    expect(onCheckpoint).toHaveBeenCalledOnce();
});

const candidate = {
    kind: 'candidatePreview', run: 1, merit: 0.1, opticalMerit: 0.1,
    frontLayers: [{ id: null, material: 'TiO2', thicknessNm: 25, locked: false }], backLayers: [],
} satisfies backend.SynthesisEvent;

const previews = windows.filter(({ name }) => name !== 'Structural');

function acceptedEvent(name: string): backend.SynthesisEvent {
    const accepted = {
        frontLayers: [{ id: 'accepted', material: 'MgF2', thicknessNm: 83, locked: false }],
        backLayers: [], merit: 0.08, opticalMerit: 0.07, layerCount: 1,
    };
    if (name === 'Structural') {
        return { kind: 'structuralStep', run: 1, step: { kind: 'best', shown: { ...accepted, layers: 1 } } };
    }
    if (name === 'Needle') {
        return { kind: 'generation', run: 1, generation: { ...accepted, number: 1, dMerit: null, rescued: false,
            closing: false, side: 'front', totalNm: 83, inserted: 'MgF2' } };
    }
    return { kind: 'reported', run: 1, ...accepted, bestMerit: 0.08, bestOpticalMerit: 0.07, steps: 1 };
}

it.each(windows)('$name resumes after Stop with one checkpoint and the original Reset baseline', async ({ name, useWindow }) => {
    const { result, send, start, started, onCheckpoint, onDesignChange } = await runningWindow(useWindow);
    act(() => send(acceptedEvent(name)));
    await act(async () => result.current.stopOpt());
    start.mockResolvedValueOnce(2);
    await act(async () => result.current.runOpt());
    expect(start.mock.lastCall).toMatchObject([{ design: { frontLayers: [{ thickness: 83 }] } }]);
    started(2);
    await act(async () => send({ ...finishedEvent(name), run: 2 }));
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]!.thickness).toBe(88);
    expect(onCheckpoint).toHaveBeenCalledOnce();
    act(() => result.current.resetOpt());
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]!.thickness).toBe(101);
    expect(result.current.canReset).toBe(false);
});

it.each([false, true])('keeps trials out of another run and its Reset (later acceptance: %s)', async later => {
    const { start, listen } = mockSynthesis();
    const { result } = renderDesignHook(() => {
        const ctx = useDesign();
        return { ...ctx, needle: useNeedleVariation(en), ge: useGradualEvolution({ ...ctx, t: en }) };
    });
    const { frontLayers, meritOperands } = design(101);
    act(() => result.current.updateDesign({ frontLayers, meritOperands }));
    const send = (event: backend.SynthesisEvent) => act(() => listen.mock.calls[event.run - 1]![0](event));
    const thickness = () => result.current.design.frontLayers[0]!.thickness;
    await act(async () => result.current.needle.runOpt());
    send({ kind: 'started', run: 1 });
    send(acceptedEvent('Needle'));
    send(candidate);
    expect(thickness()).toBe(25);
    start.mockResolvedValueOnce(2);
    await act(async () => result.current.ge.runOpt());
    expect(start.mock.lastCall).toMatchObject([{ design: { frontLayers: [{ thickness: 83 }] } }]);
    send({ kind: 'started', run: 2 });
    if (later) await act(async () => listen.mock.calls[0]![0](finishedEvent('Needle')));
    send({ ...candidate, run: 2, frontLayers: [{ ...candidate.frontLayers[0]!, thicknessNm: 47 }] });
    act(() => result.current.needle.stopOpt());
    expect(thickness()).toBe(47);
    act(() => result.current.ge.stopOpt());
    expect(thickness()).toBe(later ? 88 : 83);
    act(() => result.current.updateDesign({ referenceWavelength: 600 }));
    expect(thickness()).toBe(later ? 88 : 83);
    act(() => result.current.ge.resetOpt());
    expect(thickness()).toBe(83);
});

it.each(previews)('$name rolls back the latest preview on Stop even without an intervening render', async ({ useWindow }) => {
    const { result, started, send, onDesignChange } = mount(useWindow);
    const time = vi.spyOn(Date, 'now').mockReturnValue(1000);
    await act(async () => result.current.runOpt());
    started();
    act(() => {
        send(candidate);
        time.mockReturnValue(1200);
        send({ ...candidate, frontLayers: [{ ...candidate.frontLayers[0]!, thicknessNm: 27 }] });
        result.current.stopOpt();
    });
    expect(onDesignChange.mock.calls.map(([, value]) => value.frontLayers[0]?.thickness)).toEqual([25, 27, 101]);
});

it.each(previews)('$name rolls back only the outgoing preview when switching before a render', async ({ useWindow }) => {
    const { result, send, switchDesign, onDesignChange, onCheckpoint } = await runningWindow(useWindow);
    act(() => { send(candidate); switchDesign(); });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(202);
    switchDesign();
    expect(result.current.design.frontLayers[0]).toMatchObject({ material: 'MgF2', thickness: 101 });
    expect(onDesignChange).toHaveBeenCalledTimes(2);
    expect(onDesignChange).toHaveBeenLastCalledWith(result.current.design.id, expect.anything(),
        expect.objectContaining({ transient: true, compareDirty: true }));
    expect(onCheckpoint).toHaveBeenCalledOnce();
});

it.each(previews)('$name keeps the last accepted stack on unmount', async ({ name, useWindow }) => {
    const { send, unmount, onDesignChange } = await runningWindow(useWindow);
    act(() => {
        send(acceptedEvent(name));
        send(candidate);
    });
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]?.thickness).toBe(25);
    unmount();
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]?.thickness).toBe(83);
});

it.each(windows)('$name leaves an accepted design alone when switching after a preview', async ({ name, useWindow }) => {
    const { result, send, switchDesign, onDesignChange } = await runningWindow(useWindow);
    act(() => {
        send(candidate);
        send(acceptedEvent(name));
        switchDesign();
    });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(202);
    switchDesign();
    expect(result.current.design.frontLayers[0]?.thickness).toBe(83);
    expect(onDesignChange).toHaveBeenCalledTimes(name === 'Structural' ? 1 : 2);
});

it.each(previews)('$name cancels a preview after a notes edit and restores the accepted layers only', async ({ name, useWindow }) => {
    const { result, send, rerender, stop, onCheckpoint, onDesignChange } = await runningWindow(useWindow);
    act(() => {
        send(acceptedEvent(name));
        send(candidate);
        result.current.updateDesign({ notes: 'Keep my note' });
        rerender();
    });
    expect(stop).toHaveBeenCalledExactlyOnceWith(1);
    expect(result.current.optimizing).toBe(false);
    expect(onDesignChange.mock.lastCall![1]).toMatchObject({
        notes: 'Keep my note', frontLayers: [{ material: 'MgF2', thickness: 83 }],
    });
    expect(result.current.mf).toBeNull();
    expect(onCheckpoint).toHaveBeenCalledOnce();
});

it.each(previews)('$name rolls back after a no-op edit followed immediately by a switch', async ({ useWindow }) => {
    const { result, send, switchDesign } = await runningWindow(useWindow);
    act(() => { send(candidate); result.current.updateDesign({}); switchDesign(); });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(202);
    switchDesign();
    expect(result.current.design.frontLayers[0]?.thickness).toBe(101);
});

it.each(previews)('$name leaves edited and deleted designs alone on cleanup', async ({ useWindow }) => {
    const { result, started, send, switchDesign, closeDesign, onDesignChange } = await runningWindow(useWindow);
    act(() => {
        send(candidate);
        result.current.updateDesign({ frontLayers: [{ material: 'Ge', thickness: 50 }] });
        switchDesign();
    });
    switchDesign();
    expect(result.current.design.frontLayers[0]?.thickness).toBe(50);
    await act(async () => result.current.runOpt());
    started();
    act(() => { send(candidate); closeDesign(); });
    expect(onDesignChange).toHaveBeenCalledTimes(3);
});

it.each(previews)('$name drops the preview on worker failure without an undo entry', async ({ useWindow }) => {
    const { result, send, onDesignChange, onCheckpoint } = await runningWindow(useWindow);
    await act(async () => {
        send(candidate);
        send({ kind: 'finished', run: 1, completed: false, end: 'failed', merit: null, opticalMerit: null,
            frontLayers: null, backLayers: null, steps: null, error: 'Worker failed' });
    });
    expect(result.current).toMatchObject({ running: false, statusMsg: 'Worker failed' });
    expect(onDesignChange).toHaveBeenCalledTimes(2);
    expect(onDesignChange.mock.lastCall![1].frontLayers[0]?.thickness).toBe(101);
    expect(onCheckpoint).toHaveBeenCalledOnce();
});

it.each(windows)('$name refreshes the readout when an edit stops the run', async ({ name, useWindow }) => {
    const { result, send, stop, rerender, onDesignChange } = await runningWindow(useWindow);
    act(() => send(acceptedEvent(name)));
    expect(result.current).toMatchObject({ mf: 0.08, layerCount: 1 });
    const { mfBest } = result.current;
    onDesignChange.mockClear();
    await act(async () => {
        result.current.updateDesign({ frontLayers: [{ material: 'Ge', thickness: 50 }, { material: 'MgF2', thickness: 33 }] });
        rerender();
    });
    expect(onDesignChange).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledExactlyOnceWith(1);
    expect(result.current).toMatchObject({ running: false, optimizing: false, layerCount: 2, mf: null, mfBest });
});

for (const stage of ['candidate', 'accepted', 'finished']) {
    it.each(windows)('$name protects an edit from ' + stage + ' events before React renders', async ({ name, useWindow }) => {
        const { result, send, onDesignChange } = await runningWindow(useWindow);
        await act(async () => {
            result.current.updateDesign({ frontLayers: [{ material: 'Ge', thickness: 50 }] });
            if (stage === 'candidate') send(candidate);
            if (stage === 'accepted') send(acceptedEvent(name));
            send(finishedEvent(name));
        });
        expect(onDesignChange).toHaveBeenCalledOnce();
        expect(result.current).toMatchObject({ running: false, optimizing: false });
    });
}

function historyEvent(name: string, number: number, material = 'MgF2'): backend.SynthesisEvent {
    const layer = { id: 'film', material, thicknessNm: 83, locked: false };
    const frontLayers = number === 1 ? [layer] : [layer, { ...layer, id: 'high', material: 'TiO2', thicknessNm: 5 }];
    const backLayers = [{ ...layer, id: 'back', thicknessNm: 40 }];
    const row = {
        frontLayers, backLayers, number, layerCount: frontLayers.length, side: 'front', inserted: 'MgF2',
        merit: 0.08 / number, opticalMerit: 0.06 / number, dMerit: null, totalNm: 123,
    };
    if (name === 'Structural') return { kind: 'structuralRow', run: 1, row: {
        ...row, generation: number, kind: 'add', layers: frontLayers, elapsedMs: 1, seed: 1,
    } };
    if (name === 'Needle') return { kind: 'generation', run: 1, generation: { ...row, closing: false, rescued: false } };
    return { kind: 'row', run: 1, row: { ...row, id: number, kind: 'needle' }, replacesLast: false,
        layerCount: frontLayers.length, bestMerit: row.merit, opticalMerit: row.opticalMerit };
}

async function restoreFirst({ name, useWindow }: typeof windows[number], changes: Partial<SavedDesign> = {},
    { afterStart, material }: { afterStart?: () => void; material?: string } = {}) {
    const run = mount(useWindow);
    const { result, rerender, started, send } = run;
    act(() => {
        if (material) result.current.handleToggleCat('lab');
        result.current.updateDesign({ surfaceMode: 'both_independent', ...changes });
        rerender();
    });
    await act(async () => result.current.runOpt());
    started();
    if (afterStart) act(afterStart);
    act(() => {
        send(historyEvent(name, 1, material));
        send(historyEvent(name, 2));
        result.current.stopOpt();
    });
    act(() => {
        const tool = result.current;
        if ('cycles' in tool) tool.handleRestore(tool.cycles[0]!);
        else if ('iter' in tool) tool.handleRestore(tool.topDesigns[0]!);
        else tool.handleRestore(tool.generations[0]!);
        rerender();
    });
    return run;
}

it.each(windows)('$name restores the displayed row after switching away and back', async tool => {
    const { result, switchDesign } = await restoreFirst(tool);
    const current = tool.name === 'Structural' ? { layerCount: 1, omf: 0.06 } : { layerCount: 2, generation: 1 };
    const shown = { ...current, mf: 0.08, mfBest: 0.04 };
    expect(result.current).toMatchObject(shown);
    switchDesign();
    expect(result.current).toMatchObject({ mf: null, mfBest: null });
    switchDesign();
    expect(result.current).toMatchObject(shown);
});

it.each(windows)('$name clears the current score after an idle edit and keeps the best', async tool => {
    const { result, switchDesign, rerender } = await restoreFirst(tool);
    act(() => {
        result.current.updateDesign({ backLayers: [{ material: 'MgF2', thickness: 41 }] });
        rerender();
    });
    const edited = { mf: null, mfBest: 0.04, layerCount: tool.name === 'Structural' ? 1 : 2 };
    expect(result.current).toMatchObject(edited);
    switchDesign();
    switchDesign();
    expect(result.current).toMatchObject(edited);
});

it.each(windows)('$name rejects a historical score for changed targets on the same layers', async tool => {
    const { result, switchDesign, rerender } = await restoreFirst(tool);
    act(() => {
        result.current.updateDesign({ meritOperands: [{ id: 'target', type: 'T', enabled: true }] });
        rerender();
    });
    expect(result.current).toMatchObject({ mf: null, mfBest: 0.04 });
    switchDesign();
    switchDesign();
    expect(result.current).toMatchObject({ mf: null, mfBest: 0.04 });
});

it.each(previews)('$name counts both independent sides of a candidate and restores the count on Stop', async ({ useWindow }) => {
    const { result, rerender, send, started } = mount(useWindow);
    act(() => {
        result.current.updateDesign({ surfaceMode: 'both_independent', backLayers: [{ material: 'Ge', thickness: 41 }] });
        rerender();
    });
    await act(async () => result.current.runOpt());
    started();
    act(() => send({ ...candidate, backLayers: [...candidate.frontLayers, ...candidate.frontLayers] }));
    expect(result.current).toMatchObject({ mf: 0.1, layerCount: 3 });
    act(() => result.current.stopOpt());
    expect(result.current).toMatchObject({ mf: null, layerCount: 2 });
});

it.each(windows)('$name keeps the score when only the notes or name change', async tool => {
    const { result, rerender, switchDesign } = await restoreFirst(tool);
    act(() => {
        result.current.updateDesign({ name: 'Glass', notes: 'For the next batch' });
        rerender();
    });
    expect(result.current.mf).toBe(0.08);
    switchDesign();
    switchDesign();
    expect(result.current.mf).toBe(0.08);
});

function installGlass(n: number, other = 1.8) {
    const glass = (id: string, index: number) => ({ id, name: id, formulaNum: -1, tabData: [[400, index, 0], [800, index, 0]] });
    initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user', materials: {
        Glass: glass('Glass', n), Other: glass('Other', other),
    } } });
    notifyCatalogsChanged();
}

it.each(windows)('$name checks the glass behind a catalog ID before reusing a score', async tool => {
    try {
        installGlass(1.5);
        const { result, switchDesign } = await restoreFirst(tool, { substrate: { material: 'lab:Glass', thickness: 1 } });
        act(() => installGlass(1.5));
        expect(result.current.mf).toBe(0.08);
        act(() => installGlass(1.7));
        expect(result.current).toMatchObject({ mf: null, mfBest: 0.04 });
        switchDesign();
        switchDesign();
        expect(result.current.mf).toBeNull();
        act(() => installGlass(1.5));
        expect(result.current.mf).toBe(0.08);
    } finally { initCatalogs({}); }
});

for (const part of ['substrate', 'inserted film']) {
    it.each(windows)('$name keeps the launch catalog for the ' + part + ' when glass changes during a run', async tool => {
        try {
            installGlass(1.5);
            const substrate = part === 'substrate' ? { substrate: { material: 'lab:Glass', thickness: 1 } } : {};
            const { result, switchDesign } = await restoreFirst(tool, substrate, {
                material: part === 'inserted film' ? 'lab:Glass' : undefined,
                afterStart: () => installGlass(1.7),
            });
            expect(result.current).toMatchObject({ mf: null, mfBest: 0.04 });
            switchDesign();
            switchDesign();
            expect(result.current.mf).toBeNull();
            act(() => installGlass(1.5, 1.9));
            expect(result.current.mf).toBe(0.08);
        } finally { initCatalogs({}); localStorage.clear(); }
    });
}

it.each(windows)('$name suppresses stale live and final scores when the substrate changes during a run', async ({ name, useWindow }) => {
    try {
        installGlass(1.5);
        const { result, send, started, rerender } = mount(useWindow);
        act(() => {
            result.current.updateDesign({ substrate: { material: 'lab:Glass', thickness: 1 } });
            rerender();
        });
        await act(async () => result.current.runOpt());
        started();
        act(() => send(acceptedEvent(name)));
        expect(result.current.mf).toBe(0.08);
        act(() => installGlass(1.5, 1.9));
        expect(result.current.mf).toBe(0.08);
        act(() => installGlass(1.7));
        expect(result.current.mf).toBeNull();
        act(() => send(acceptedEvent(name)));
        expect(result.current.mf).toBeNull();
        await act(async () => send(finishedEvent(name)));
        expect(result.current).toMatchObject({ running: false, mf: null, statusMsg: '' });
    } finally { initCatalogs({}); }
});

it.each(windows)('$name clears an idle score when another optimizer accepts a different stack', async tool => {
    const { result, rerender } = await restoreFirst(tool);
    const { frontLayers } = result.current.design;
    act(() => {
        result.current.updateDesign({ frontLayers: [{ ...frontLayers[0], thickness: 72 }] }, { transient: true });
        rerender();
    });
    expect(result.current).toMatchObject({ mf: null, mfBest: 0.04 });
    act(() => {
        result.current.updateDesign({ frontLayers }, { transient: true });
        rerender();
    });
    expect(result.current).toMatchObject({ mf: 0.08, mfBest: 0.04 });
});

it.each(windows)('$name matches identical stacks to the run with the current targets', async tool => {
    const { result, rerender, start, started, send } = await restoreFirst(tool);
    const original = result.current.design.meritOperands;
    const setTargets = (meritOperands: SavedDesign['meritOperands']) => act(() => {
        result.current.updateDesign({ meritOperands });
        rerender();
    });
    setTargets([{ id: 'target', type: 'T', enabled: true }]);
    start.mockResolvedValueOnce(2);
    await act(async () => result.current.runOpt());
    started(2);
    act(() => result.current.stopOpt());
    expect(result.current.mf).toBeNull();
    start.mockResolvedValueOnce(3);
    await act(async () => result.current.runOpt());
    started(3);
    const event = historyEvent(tool.name, 1);
    if (event.kind === 'generation') event.generation.merit = 0.05;
    if (event.kind === 'row' || event.kind === 'structuralRow') event.row.merit = 0.05;
    act(() => {
        send({ ...event, run: 3 });
        result.current.stopOpt();
    });
    expect(result.current.mf).toBe(0.05);
    setTargets(original);
    expect(result.current.mf).toBe(0.08);
});

it.each(windows)('$name clears the completion message when an edit invalidates the score', async ({ name, useWindow }) => {
    const { result, send, rerender } = await runningWindow(useWindow);
    await act(async () => send(finishedEvent(name)));
    expect(result.current.statusMsg).toBeTruthy();
    act(() => {
        result.current.updateDesign({ frontLayers: [{ material: 'Ge', thickness: 41 }] });
        rerender();
    });
    expect(result.current).toMatchObject({ mf: null, statusMsg: '' });
    act(() => {
        result.current.resetOpt();
        rerender();
    });
    expect(result.current.statusMsg).toBeTruthy();
});
