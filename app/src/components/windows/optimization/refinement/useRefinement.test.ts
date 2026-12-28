import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createElement, useState, type ContextType, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import * as backend from '../../../../backend/index.js';
import type { RefinementEvent } from '../../../../backend/types/RefinementEvent.js';
import * as solver from '../../../../utils/refinement/runRefinement.js';
import { automaticMaxIter, defaultMaxIter } from '../../../../utils/refinement/methods.js';
import { ControlBar } from './ControlBar.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext, DesignProvider, useDesign } from '../../../../state/DesignContext.js';
import { useRefinementWorkspaceShortcut, WindowShortcutHost } from '../../../docking/windowShortcuts.js';
import { NumberField } from '../../../ui/numberField.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { useRefinement } from './useRefinement.js';

const analysisEvaluate = vi.fn();

beforeEach(() => {
    analysisEvaluate.mockReset().mockResolvedValue({
        computed: [null], errors: [null], bandLevels: [null], chromas: [null], shares: [null], mf: null, omf: null,
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it.each([false, true])('updates both scores directly across layer and operand edits (cone enabled: %s)', async enabled => {
    const answers: Array<(value: unknown) => void> = [];
    analysisEvaluate.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
    const answer = (mf: number) => act(async () => answers.shift()!({
        computed: [mf], errors: [null], bandLevels: [null], chromas: [null], shares: [1], mf, omf: mf / 2,
    }));
    const row = { id: 'target', type: 'MNT', enabled: true, target: 5, weight: 1 };
    let design = { id: 'edits', frontLayers: [{ thickness: 100 }], backLayers: [], mfEvalMode: 'side',
        cone: { enabled, halfAngleDeg: 5, gridPoints: 3 }, meritOperands: [row] };
    const { result, rerender } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }) => createElement(DesignContext.Provider, {
            value: { design } as unknown as ContextType<typeof DesignContext>,
        }, children),
    });
    await answer(0.5);
    design = { ...design, frontLayers: [{ thickness: 120 }] };
    rerender();
    expect(result.current).toMatchObject({ mf: 0.5, omf: 0.25 });
    await answer(0.25);
    design = { ...design, meritOperands: [row, { ...row, id: 'second' }] };
    rerender();
    expect(result.current).toMatchObject({ mf: 0.25, omf: 0.125, computed: [] });
    await answer(0.75);
    expect(result.current).toMatchObject({ mf: 0.75, omf: 0.375 });
    design = { ...design, mfEvalMode: 'total' };
    rerender();
    expect(result.current).toMatchObject({ mf: null, omf: null });
});

it('keeps the run outcome in place while the cone merit recalculates', () => {
    analysisEvaluate.mockReturnValue(new Promise(() => {}));
    const design = { id: 'refinement-cone', frontLayers: [], backLayers: [],
        cone: { enabled: true, halfAngleDeg: 5, gridPoints: 3 },
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, target: 5, weight: 1 }] };
    function Toolbar() {
        return createElement(ControlBar, { ...useRefinement({ t: en }), stopReason: 'target',
            c: getPalette(), t: en, surfaceMode: 'front_only', mfEvalMode: 'side', evalDetail: null });
    }
    render(createElement(DesignContext.Provider, {
        value: { design } as unknown as ContextType<typeof DesignContext>,
    }, createElement(Toolbar)));
    expect(analysisEvaluate).toHaveBeenCalledWith('meritDisplay', expect.anything());
    expect(screen.getByRole('status').textContent).toBe(en.refinement.targetReached);
});

it('only handles F5 while the mounted Refinement tab is visible', () => {
    const designContext = { design: { id: 'refinement-shortcut', meritOperands: [] } } as unknown as ContextType<typeof DesignContext>;
    let visible = false;
    const { result, rerender } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignContext.Provider, { value: designContext },
            createElement(WindowVisibilityProvider, { visible }, children)),
    });

    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(true);
    expect(result.current.stopReason).toBeNull();
    visible = true;
    rerender();
    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(false);
    expect(result.current.stopReason).toBe('noOperands');
    visible = false;
    rerender();
    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(true);
});


it('sends default, automatic and explicit iteration limits from the toolbar and F5', async () => {
    const designContext = { design: { id: 'refinement-cycles', frontLayers: [], backLayers: [],
        meritOperands: [{ id: 'test-min', type: 'MNT', enabled: true, target: 5, weight: 1 }] },
        beginOptimization: vi.fn(), endOptimization: vi.fn() } as unknown as ContextType<typeof DesignContext>;
    const run = vi.spyOn(solver, 'runRefinement').mockResolvedValue({
        completed: false, stopReason: 'stopped', iter: 0, mf: null, omf: null, mfInitial: null,
        omfInitial: null, frontLayers: null, backLayers: null, seed: null,
    });
    function Toolbar() {
        const state = useRefinement({ t: en });
        return createElement(ControlBar, { ...state, c: getPalette('Light'), t: en, surfaceMode: 'front_only', mfEvalMode: 'side', evalDetail: null });
    }
    const view = render(createElement(DesignContext.Provider, { value: designContext }, createElement(Toolbar)));
    try {
        expect(analysisEvaluate).toHaveBeenCalledWith('meritDisplay', expect.objectContaining({
            design: expect.objectContaining({ id: 'refinement-cycles' }),
            operands: expect.arrayContaining([expect.objectContaining({ id: 'test-min' })]),
        }));
        const select = screen.getByRole('combobox', { name: en.refinement.maxIterations }) as HTMLSelectElement;
        const change = (value: string) => fireEvent.change(select, { target: { value } });
        const start = async () => {
            await act(async () => { fireEvent.keyDown(window, { key: 'F5' }); });
            return run.mock.lastCall?.[2];
        };
        expect(select.selectedOptions[0]!.textContent).toBe(en.refinement.automaticCycles);
        expect(await start()).toMatchObject({ maxIter: null, automaticLimits: false });
        change('5');
        expect((await start())?.maxIter).toBe(5);
        change('custom');
        const custom = screen.getByLabelText(en.refinement.maxIterations, { selector: 'input' });
        fireEvent.change(custom, { target: { value: '10' } });
        fireEvent.blur(custom);
        expect(select.value).toBe('custom');
        expect((await start())?.maxIter).toBe(10);
        change('default');
        expect((await start())?.maxIter).toBeNull();
        change('custom');
        expect((await start())?.maxIter).toBe(10);
        expect(run.mock.lastCall?.[2].threads).toBeGreaterThan(0);

        const method = screen.getByRole('combobox', { name: /^Method/ }) as HTMLSelectElement;
        const originalMethod = method.value;
        fireEvent.change(method, { target: { value: 'all' } });
        expect(screen.getByLabelText(en.refinement.nRestarts)).toBeInstanceOf(HTMLInputElement);
        expect(await start()).toMatchObject({ method: 'all', maxIter: 10, automaticLimits: false, nRestarts: 20 });
        change('default');
        expect(select.selectedOptions[0]!.textContent).toBe(en.refinement.methodCycles);
        const help = screen.getByRole('button', { name: en.refinement.iterationHelp });
        fireEvent.mouseEnter(help);
        const limits = screen.getByRole('region', { name: en.refinement.iterationHelp });
        expect(within(limits).getByText(en.refinement.cyclesPerRestart(defaultMaxIter('dls-multi')))).toBeTruthy();
        expect(within(limits).getByText(en.refinement.cyclesPerRestart(automaticMaxIter('dls-multi')))).toBeTruthy();
        fireEvent.keyDown(help, { key: 'Escape' });
        expect(screen.queryByRole('region', { name: en.refinement.iterationHelp })).toBeNull();
        expect(await start()).toMatchObject({ method: 'all', maxIter: null, automaticLimits: false });
        change('automatic');
        expect(select.selectedOptions[0]!.textContent).toBe(en.refinement.automaticCycles);
        expect(await start()).toMatchObject({ method: 'all', maxIter: null, automaticLimits: true });
        fireEvent.change(method, { target: { value: originalMethod } });
        expect(select.selectedOptions[0]!.textContent).toBe(en.refinement.automaticCycles);
    } finally {
        run.mockRestore();
        view.unmount();
    }
});

it.each(['all', 'dls-multi'])('counts methods separately from DLS restarts in %s', async method => {
    vi.useFakeTimers();
    const design = { id: 'progress-' + method, frontLayers: [], backLayers: [],
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, target: 5, weight: 1 }] };
    const context = { design, getDesignState: () => ({ designs: { [design.id]: design } }),
        updateDesign: vi.fn(), beginOptimization: vi.fn(), endOptimization: vi.fn() };
    let send!: (event: RefinementEvent) => void;
    const listen = vi.spyOn(backend, 'onRefinement').mockImplementation(async handler => {
        send = handler;
        return () => {};
    });
    const start = vi.spyOn(backend, 'startRefinement').mockResolvedValue(1);
    const stop = vi.spyOn(backend, 'stopRefinement').mockResolvedValue(true);
    function Toolbar() {
        return createElement(ControlBar, { ...useRefinement({ t: en }), c: getPalette(), t: en,
            surfaceMode: 'front_only', mfEvalMode: 'side', evalDetail: null });
    }
    const view = render(createElement(DesignContext.Provider, {
        value: context as unknown as ContextType<typeof DesignContext>,
    }, createElement(Toolbar)));
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: /^Method/ });
    const previous = select.value;
    try {
        fireEvent.change(select, { target: { value: method } });
        const restarts = screen.getByLabelText(en.refinement.nRestarts);
        fireEvent.change(restarts, { target: { value: '1000' } });
        fireEvent.blur(restarts);
        await act(async () => { fireEvent.keyDown(window, { key: 'F5' }); });
        act(() => send({ kind: 'started', run: 1, seed: 1 }));
        act(() => vi.advanceTimersByTime(150));
        const status = screen.getByRole('status');
        const progress = (name: string, methodIndex: number, restartsDone: number) => act(() => send({
            kind: 'progress', run: 1, method: name, methodIndex, restartsDone, iteration: 37163,
            merit: 0.02, opticalMerit: 0.02, bestMerit: 0.02, layers: { front: [], back: [] },
        }));
        if (method === 'all') {
            progress('cg', 0, 0);
            expect(status.textContent).toBe('method 1/9');
            progress('sa', 7, 0);
            expect(status.textContent).toBe('method 8/9');
        }
        for (const count of [1, 782, 1000]) {
            progress('dls-multi', method === 'all' ? 8 : 0, count);
            const prefix = method === 'all' ? 'method 9/9 ' : '';
            expect(status.textContent).toBe(`${prefix}Restart ${count} / 1000`);
        }
        await act(async () => send({ kind: 'finished', run: 1, completed: false, end: 'stopped',
            iterations: 37163, merit: null, opticalMerit: null, initialMerit: null, initialOpticalMerit: null,
            layers: null, seed: 1, message: null, error: null }));
        expect(status.textContent).toBe('');
    } finally {
        fireEvent.change(select, { target: { value: previous } });
        view.unmount();
        listen.mockRestore();
        start.mockRestore();
        stop.mockRestore();
    }
});

it('keeps the readout steady when F5 starts and locks settings without delaying Stop', async () => {
    vi.useFakeTimers();
    const design = { id: 'refinement-start', frontLayers: [{ thickness: 100 }], backLayers: [],
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, target: 5, weight: 1 }] };
    function Provider() {
        const [current, setCurrent] = useState(design);
        const updateDesign = (patch: Partial<typeof design>) => setCurrent(prev => ({ ...prev, ...patch }));
        const context = { design: current, getDesignState: () => ({ designs: { [current.id]: current } }),
            updateDesign, beginOptimization: vi.fn(), endOptimization: vi.fn() };
        return createElement(DesignContext.Provider, {
            value: context as unknown as ContextType<typeof DesignContext>,
        }, createElement(Toolbar));
    }
    analysisEvaluate.mockResolvedValueOnce({
        computed: [0.5], errors: [null], bandLevels: [null], chromas: [null], shares: [1], mf: 0.5, omf: 0.125,
    }).mockReturnValue(new Promise(() => {}));
    let finish!: (value: Awaited<ReturnType<typeof solver.runRefinement>>) => void;
    const pending = new Promise<Awaited<ReturnType<typeof solver.runRefinement>>>(resolve => { finish = resolve; });
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        return pending;
    });
    function Toolbar() {
        return createElement(ControlBar, { ...useRefinement({ t: en }), c: getPalette(), t: en,
            surfaceMode: 'front_only', mfEvalMode: 'side', evalDetail: null });
    }
    const view = render(createElement(Provider));
    try {
        await act(async () => {});
        const method = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
        const readout = view.container.querySelector('[data-refinement-readout]')!;
        const initial = readout.textContent;
        expect(initial).toContain('0.125000');
        fireEvent.keyDown(window, { key: 'F5' });
        expect(method.disabled).toBe(true);
        expect(screen.getByRole('button', { name: en.refinement.stop })).toBeTruthy();
        expect(readout.textContent).toBe(initial);
        act(() => vi.advanceTimersByTime(150));
        expect(readout.textContent).not.toContain('0.125000');
        act(() => run.mock.lastCall?.[3]?.onProgress?.({ iter: 5, mf: 0.24, omf: 0.1 }));
        expect(readout.textContent).toContain('0.240000');
        await act(async () => finish({
            completed: true, stopReason: 'stalled', iter: 6, mf: 0.2, omf: 0.08, mfInitial: 0.5, omfInitial: 0.125,
            frontLayers: [{ thickness: 110 }], backLayers: [], seed: null,
        }));
        expect(method.disabled).toBe(false);
        expect(analysisEvaluate).toHaveBeenCalledTimes(2);
        expect(readout.textContent).toContain('0.200000');
        expect(readout.textContent).toContain('0.080000');
        expect(readout.querySelector('.refinement-metric-best dd')!.textContent).toBe('0.200000');
        expect(readout.querySelector('.refinement-metric-initial dd')!.textContent).toBe('0.500000');
        expect(readout.querySelector('.refinement-metric-iter dd')!.textContent).toBe('6');
    } finally {
        run.mockRestore();
        view.unmount();
    }
});

it('keeps the Run button mounted and shows the optical merit reported by the active run', async () => {
    const designContext = {
        design: { id: 'refinement-optical-merit', frontLayers: [], backLayers: [],
            meritOperands: [{ id: 'limit', type: 'MNT', enabled: true, target: 5, weight: 1 }] },
        beginOptimization: vi.fn(), endOptimization: vi.fn(),
    } as unknown as ContextType<typeof DesignContext>;
    let finish!: (value: Awaited<ReturnType<typeof solver.runRefinement>>) => void;
    const pending = new Promise<Awaited<ReturnType<typeof solver.runRefinement>>>(resolve => { finish = resolve; });
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        hooks?.onProgress?.({ iter: 2, mf: 0.26, omf: 0.08 });
        return pending;
    });
    function Toolbar() {
        const state = useRefinement({ t: en });
        return createElement(ControlBar, { ...state, c: getPalette('Light'), t: en, surfaceMode: 'front_only', mfEvalMode: 'side', evalDetail: null });
    }
    const view = render(createElement(DesignContext.Provider, { value: designContext }, createElement(Toolbar)));
    try {
        expect(screen.getByRole('status').textContent).toBe('');
        const button = screen.getByRole('button', { name: en.refinement.run });
        fireEvent.click(button);
        expect(screen.getByRole('button', { name: en.refinement.stop })).toBe(button);
        const opticalMerit = screen.getByText('OMF', { exact: true }).parentElement!;
        expect(within(opticalMerit).getByText('0.080000')).toBeTruthy();
        expect(opticalMerit.title).toBe(en.refinement.omfTip);
    } finally {
        await act(async () => finish({
            completed: false, stopReason: 'stopped', iter: 2, mf: null, omf: null, mfInitial: null,
            omfInitial: null, frontLayers: null, backLayers: null, seed: null,
        }));
        run.mockRestore();
        view.unmount();
    }
});

it.each([
    { method: 'sqp', completed: true, useRecord: true },
    { method: 'sqp', completed: false, useRecord: false },
    { method: 'all', completed: true, useRecord: false },
    { method: 'dls-multi', completed: true, useRecord: false },
])('uses the full trend only for a completed run of one method ($method, completed=$completed)', async ({ method, completed, useRecord }) => {
    const designContext = {
        design: { id: 'refinement-trend', frontLayers: [], backLayers: [],
            meritOperands: [{ id: 'limit', type: 'MNT', enabled: true, target: 5, weight: 1 }] },
        beginOptimization: vi.fn(), endOptimization: vi.fn(), updateDesign: vi.fn(),
    } as unknown as ContextType<typeof DesignContext>;
    const sampled = [{ iter: 0, mf: 0.06 }, { iter: 29, mf: 0.001 }];
    const recorded = [sampled[0]!, { iter: 8, mf: 0.001 }, sampled[1]!];
    let finish!: (value: Awaited<ReturnType<typeof solver.runRefinement>>) => void;
    const pending = new Promise<Awaited<ReturnType<typeof solver.runRefinement>>>(resolve => { finish = resolve; });
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        hooks?.onProgress?.({ iter: 29, mfHistory: sampled });
        return pending;
    });
    const { result, unmount } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignContext.Provider, { value: designContext }, children),
    });
    try {
        act(() => result.current.onMethod(method));
        act(() => result.current.onRun());
        expect(result.current.plotHistory).toEqual(sampled);
        const row = {
            method: method === 'all' ? 'sqp' : method, iter: 29, mf: 0.001, omf: 0.001,
            layerSide: 'frontLayers' as const, frontLayers: [], backLayers: [], mfHistory: recorded,
            ...(method === 'dls-multi' ? { restarts: 2 } : {}),
        };
        await act(async () => {
            run.mock.lastCall?.[3]?.onRecord?.(row);
            finish({
                completed, stopReason: completed ? 'stalled' : 'stopped', iter: 29, mf: 0.001, omf: 0.001,
                mfInitial: 0.06, omfInitial: 0.06, frontLayers: [], backLayers: [], seed: null,
            });
        });
        expect(result.current.plotHistory).toEqual(useRecord ? recorded : sampled);
        const entry = result.current.histEntries[0]!;
        act(() => result.current.onSelectHistory(entry));
        expect(result.current.plotHistory).toEqual(recorded);
        act(() => result.current.onSelectHistory(entry));
        expect(result.current.plotHistory).toEqual(useRecord ? recorded : sampled);
    } finally {
        unmount();
        run.mockRestore();
    }
});

function nativeRefinement() {
    let send!: (event: RefinementEvent) => void;
    vi.spyOn(backend, 'onRefinement').mockImplementation(async handler => { send = handler; return () => {}; });
    const start = vi.spyOn(backend, 'startRefinement').mockResolvedValue(1);
    const stop = vi.spyOn(backend, 'stopRefinement').mockResolvedValue(true);
    const layers = (nm: number) => ({ front: [nm], back: [] });
    return {
        start, stop,
        started: () => act(() => send({ kind: 'started', run: 1, seed: null })),
        progress: (nm: number, merit: number) => act(() => send({
            kind: 'progress', run: 1, method: 'sqp', iteration: 2, methodIndex: 0, restartsDone: 0,
            merit, opticalMerit: merit, bestMerit: 0.1, layers: layers(nm),
        })),
        finish: (nm: number, completed: boolean) => act(async () => send({
            kind: 'finished', run: 1, completed, end: completed ? 'target' : 'stopped', iterations: 3,
            merit: 0.05, opticalMerit: 0.05, initialMerit: 1, initialOpticalMerit: 1,
            layers: layers(nm), seed: null, message: null, error: null,
        })),
    };
}

function refinementDesign() {
    return { frontLayers: [{ id: 'a', thickness: 100 }], backLayers: [],
        meritOperands: [{ id: 'min', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
}

function refinementRun(id: string) {
    const design = { id, ...refinementDesign() };
    let stored = design;
    const updateDesign = vi.fn((patch: Pick<typeof design, 'frontLayers' | 'backLayers'>) => { stored = { ...stored, ...patch }; });
    const getDesignState = () => ({ designs: { [id]: stored } });
    const context = { design, updateDesign, getDesignState, checkpoint: vi.fn(), beginOptimization: vi.fn(), endOptimization: vi.fn() };
    const { result } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignContext.Provider, {
            value: context as unknown as ContextType<typeof DesignContext>,
        }, children),
    });
    return { ...context, result, ...nativeRefinement() };
}

function editableRun(wrapper: React.ComponentType<{ children: ReactNode }> = DesignProvider) {
    const { result, unmount } = renderHook(() => ({ ctx: useDesign(), toolbar: useRefinement({ t: en }) }), { wrapper });
    act(() => result.current.ctx.updateDesign(refinementDesign()));
    return { result, unmount, ...nativeRefinement() };
}

it.each(['target', 'thickness'])('starts once with the %s committed by F5 blur', async field => {
    const { result, start, stop, finish } = editableRun();
    render(createElement(NumberField, {
        value: field === 'target' ? 5 : 100,
        onChange: value => {
            if (field === 'target') result.current.toolbar.onEdit('min', 'target', value);
            else result.current.ctx.updateLayer('front', 'a', { thickness: value! });
        },
    }));
    const input = screen.getByRole('textbox');
    input.focus();
    fireEvent.change(input, { target: { value: '27' } });
    fireEvent.keyDown(input, { key: 'F5' });
    expect(result.current.toolbar.running).toBe(true);
    await act(async () => {});
    expect(start).toHaveBeenCalledOnce();
    expect(start.mock.calls[0]![0]).toMatchObject({
        operands: [{ target: field === 'target' ? 27 : 5 }],
        design: { frontLayers: [{ thickness: field === 'thickness' ? 27 : 100 }] },
    });
    fireEvent.keyDown(window, { key: 'F5' });
    expect(stop).toHaveBeenCalledExactlyOnceWith(1);
    await finish(113, false);
});

it('commits edits when forwarding F5 to another window without turning Stop into another Run', async () => {
    const frame = render(createElement('iframe')).container.querySelector('iframe')!;
    const view = frame.contentWindow!;
    vi.spyOn(view, 'focus').mockImplementation(() => {});
    function Workspace({ children }: { children: ReactNode }) {
        const shortcuts = useRefinementWorkspaceShortcut({
            tree: null, focusedGroup: { current: null }, openRefinement: vi.fn(),
            floats: [{ id: 'tool', toolId: 'refinement' }], floatWindows: new Map([['tool', view]]),
        });
        return createElement(DesignProvider, null, createElement(WindowShortcutHost.Provider, {
            value: { ...shortcuts, view },
        }, createElement(WindowCopyProvider, { copyId: 'tool' }, children)));
    }
    const { result, start, stop, finish } = editableRun(Workspace);
    render(createElement('input', {
        onBlur: event => result.current.ctx.updateLayer('front', 'a', { thickness: Number(event.currentTarget.value) }),
    }));
    const input = screen.getByRole('textbox');
    const edit = async (value: string) => {
        input.focus();
        fireEvent.change(input, { target: { value } });
        await act(async () => { fireEvent.keyDown(input, { key: 'F5' }); });
    };
    await edit('125');
    expect(start.mock.calls[0]![0].design).toMatchObject({ frontLayers: [{ thickness: 125 }] });
    await edit('180');
    expect(stop).toHaveBeenCalledExactlyOnceWith(1);
    expect(start).toHaveBeenCalledOnce();
    expect(result.current.toolbar.running).toBe(false);
    await finish(113, false);
    expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(180);
});

it.each(['onStop', 'onBest'] as const)('rejects late Best after an external edit following %s', async action => {
    const { result, started, progress, finish } = editableRun();
    await act(async () => result.current.toolbar.onRun());
    started();
    progress(110, 0.1);
    act(() => result.current.toolbar[action]());
    act(() => result.current.ctx.updateLayer('front', 'a', { thickness: 202 }));
    await finish(113, false);
    expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(202);
    expect(result.current.toolbar.mfBest).toBe(0.1);
    act(() => result.current.toolbar.onBest());
    expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(110);
});

it('allows a late Best after applying the current Best without other edits', async () => {
    const { result, started, progress, finish } = editableRun();
    await act(async () => result.current.toolbar.onRun());
    started();
    progress(110, 0.1);
    progress(120, 0.4);
    act(() => result.current.toolbar.onBest());
    await finish(113, false);
    expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(110);
    expect(result.current.toolbar.mfBest).toBe(0.05);
    act(() => result.current.toolbar.onBest());
    expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(113);
});

it('allows F5 to stop an unconfirmed run and ignores a late start without taking an undo checkpoint', async () => {
    const run = refinementRun('pending-start');
    await act(async () => run.result.current.onRun());
    expect(run.result.current.running).toBe(true);
    expect(run.beginOptimization).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: 'F5' });
    expect(run.stop).toHaveBeenCalledWith(1);
    run.started();
    run.progress(110, 0.1);
    await run.finish(110, true);
    expect(run.endOptimization).toHaveBeenCalledOnce();
    expect(run.result.current.canReset).toBe(false);
    expect(run.checkpoint).not.toHaveBeenCalled();
    expect(run.updateDesign).not.toHaveBeenCalled();
});

it('skips the native run when Stop arrives while subscribing', async () => {
    const run = refinementRun('pending-listener');
    await act(async () => {
        run.result.current.onRun();
        run.result.current.onStop();
    });
    expect(run.start).not.toHaveBeenCalled();
});

it.each(['onBest', 'onStop'] as const)('leaves the displayed layers untouched after %s while keeping the final best available', async action => {
    const run = refinementRun('late-' + action);
    await act(async () => run.result.current.onRun());
    run.started();
    run.progress(110, 0.1);
    run.progress(120, 0.4);
    act(() => run.result.current[action]());
    expect(run.updateDesign.mock.lastCall?.[0].frontLayers[0]!.thickness).toBe(action === 'onBest' ? 110 : 120);
    run.updateDesign.mockClear();
    run.progress(130, 0.3);
    await run.finish(105, action === 'onBest');
    expect(run.updateDesign).not.toHaveBeenCalled();
    expect(run.result.current.position).toBeNull();
    act(() => run.result.current.onBest());
    expect(run.updateDesign.mock.lastCall?.[0].frontLayers[0]!.thickness).toBe(105);
});

it('publishes only changed thicknesses, including a return to the original stack in one batch', async () => {
    const run = refinementRun('same-layers');
    await act(async () => run.result.current.onRun());
    run.started();
    run.progress(100, 0.1);
    expect(run.updateDesign).not.toHaveBeenCalled();
    act(() => {
        run.progress(105, 0.1);
        run.progress(105, 0.1);
        run.progress(100, 0.1);
    });
    await run.finish(100, true);
    expect(run.updateDesign.mock.calls.map(([patch]) => patch.frontLayers[0]!.thickness)).toEqual([105, 100]);
    expect(run.result.current.mfBest).toBe(0.05);
});

it.each(['edit', 'stop'])('keeps Reset consistent when Refinement reopens after %s', async action => {
    const { result, started, progress, finish, unmount } = editableRun();
    await act(async () => result.current.toolbar.onRun());
    started();
    progress(110, 0.1);
    act(() => {
        if (action === 'stop') result.current.toolbar.onStop();
        else result.current.ctx.updateLayer('front', 'a', { thickness: 202 });
    });
    await finish(113, false);
    const { ctx, toolbar } = result.current;
    expect(toolbar.canReset).toBe(action === 'stop');
    unmount();
    const reopened = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }) => createElement(DesignContext.Provider, { value: ctx }, children),
    });
    expect(reopened.result.current.canReset).toBe(toolbar.canReset);
});

it('keeps the previous design’s Reset baseline on a switch to a different edit revision', async () => {
    const native = nativeRefinement();
    const first = { id: 'preserve-reset', ...refinementDesign() };
    const other = { ...first, id: 'different-revision' };
    let design = first;
    const getDesignState = () => ({ designs: { [first.id]: first, [other.id]: other } });
    const getDesignRevision = (id = design.id) => id === first.id ? 2 : 5;
    const { result, rerender } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }) => createElement(DesignContext.Provider, {
            value: { design, getDesignState, getDesignRevision, updateDesign: vi.fn(),
                beginOptimization: vi.fn(), endOptimization: vi.fn() } as unknown as ContextType<typeof DesignContext>,
        }, children),
    });
    await act(async () => result.current.onRun());
    native.started();
    design = other;
    rerender();
    await native.finish(110, false);
    expect(result.current.canReset).toBe(false);
    design = first;
    rerender();
    expect(result.current.canReset).toBe(true);
});

it('publishes the final stack if another optimizer replaced the last preview', async () => {
    const { result, started, progress, finish } = editableRun();
    await act(async () => result.current.toolbar.onRun());
    started();
    progress(110, 0.1);
    act(() => result.current.ctx.updateDesign({
        frontLayers: [{ id: 'alternate', thickness: 83 }],
    }, { transient: true }));
    await finish(110, true);
    expect(result.current.ctx.design.frontLayers[0]).toMatchObject({ id: 'a', thickness: 110 });
});

it('ends refinement on a manual layer edit and never applies queued progress over it', async () => {
    let finish!: (value: Awaited<ReturnType<typeof solver.runRefinement>>) => void;
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        return new Promise(resolve => { finish = resolve; });
    });
    const { result } = renderHook(() => ({ ctx: useDesign(), toolbar: useRefinement({ t: en }) }), { wrapper: DesignProvider });
    const layers = (thickness: number) => ({ frontLayers: [{ id: 'a', thickness }], backLayers: [] });
    try {
        act(() => result.current.ctx.updateDesign({ ...layers(100), meritOperands: [
            { id: 'min', type: 'MNT', enabled: true, weight: 1, target: 5 },
        ] }));
        act(() => result.current.toolbar.onRun());
        const hooks = run.mock.lastCall![3]!;
        act(() => hooks.onProgress?.({ design: layers(110) }));
        expect(result.current.ctx.isOptimizing).toBe(true);
        act(() => {
            result.current.ctx.updateLayer('front', 'a', { thickness: 202 });
            hooks.onProgress?.({ design: layers(111) });
        });
        expect(result.current.ctx.isOptimizing).toBe(false);
        expect(hooks.signal?.aborted).toBe(true);
        await act(async () => finish({ ...layers(112), completed: true, stopReason: 'target', iter: 6,
            mf: 0.1, omf: 0.1, mfInitial: 0.5, omfInitial: 0.5, seed: null }));
        expect(result.current.ctx.design.frontLayers[0]!.thickness).toBe(202);
        expect(result.current.toolbar.stopReason).toBeNull();
    } finally { run.mockRestore(); }
});

it('lets only one Refinement copy write a design, including after Stop while its solver unwinds', async () => {
    const updateDesign = vi.fn();
    const design = { id: 'writer-test', frontLayers: [], backLayers: [],
        meritOperands: [{ id: 'min', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
    const context = { design, getDesignState: () => ({ designs: { [design.id]: design } }),
        updateDesign, beginOptimization: vi.fn(), endOptimization: vi.fn() } as unknown as ContextType<typeof DesignContext>;
    const finishes: (() => void)[] = [];
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        return new Promise(resolve => finishes.push(() => resolve({
            completed: false, stopReason: 'stopped', iter: 0, mf: null, omf: null, mfInitial: null,
            omfInitial: null, frontLayers: null, backLayers: null, seed: null,
        })));
    });
    let front = 0;
    const copy = (i: number) => renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignContext.Provider, { value: context },
            createElement(WindowVisibilityProvider, { visible: i === front }, children)),
    });
    const first = copy(0);
    const second = copy(1);
    const progress = (i: number) => run.mock.calls[i]![3]?.onProgress?.({ design: { frontLayers: [{ thickness: 100 + i }], backLayers: [] } });
    try {
        act(() => first.result.current.onRun());
        front = 1;
        first.rerender();
        second.rerender();
        expect(second.result.current.otherWriter).toBe(true);
        fireEvent.keyDown(window, { key: 'F5' });
        expect(run).toHaveBeenCalledTimes(1);
        act(() => progress(0));
        expect(updateDesign).toHaveBeenCalledTimes(1);

        act(() => first.result.current.onStop());
        fireEvent.keyDown(window, { key: 'F5' });
        expect(run).toHaveBeenCalledTimes(2);
        // A late patch and finalizer from the old solver cannot write or release the new writer.
        await act(async () => { progress(0); finishes[0]!(); });
        expect(updateDesign).toHaveBeenCalledTimes(1);
        expect(first.result.current.otherWriter).toBe(true);
        act(() => progress(1));
        expect(updateDesign).toHaveBeenCalledTimes(2);
        await act(async () => { finishes[1]!(); });
        expect(first.result.current.otherWriter).toBe(false);
    } finally {
        first.unmount();
        second.unmount();
        run.mockRestore();
    }
});
