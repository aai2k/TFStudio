import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createElement, type ContextType, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import * as solver from '../../../../utils/refinement/runRefinement.js';
import { ControlBar } from './ControlBar.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext } from '../../../../state/DesignContext.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { useRefinement } from './useRefinement.js';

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


it('sends default and explicit cycle limits for single methods and Try all from the toolbar and F5', async () => {
    const designContext = { design: { id: 'refinement-cycles', frontLayers: [], backLayers: [],
        meritOperands: [{ id: 'test-min', type: 'MNT', enabled: true, target: 5, weight: 1 }] } } as unknown as ContextType<typeof DesignContext>;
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
        const select = screen.getByRole('combobox', { name: /^Cycles/ }) as HTMLSelectElement;
        const change = (value: string) => fireEvent.change(select, { target: { value } });
        const start = async () => {
            await act(async () => { fireEvent.keyDown(window, { key: 'F5' }); });
            return run.mock.lastCall?.[2];
        };
        expect(select.value).toBe('automatic');
        expect((await start())?.maxIter).toBeNull();
        change('5');
        expect((await start())?.maxIter).toBe(5);
        change('custom');
        const custom = screen.getByLabelText(en.refinement.cycles, { selector: 'input' });
        fireEvent.change(custom, { target: { value: '10' } });
        fireEvent.blur(custom);
        expect(select.value).toBe('custom');
        expect((await start())?.maxIter).toBe(10);
        change('automatic');
        expect((await start())?.maxIter).toBeNull();
        change('custom');
        expect((await start())?.maxIter).toBe(10);
        expect(run.mock.lastCall?.[2].threads).toBeGreaterThan(0);

        const method = screen.getByRole('combobox', { name: /^Method/ }) as HTMLSelectElement;
        const originalMethod = method.value;
        fireEvent.change(method, { target: { value: 'all' } });
        expect(screen.getByRole('combobox', { name: /^Cycles/ })).toBe(select);
        expect(screen.getByLabelText(en.refinement.nRestarts)).toBeInstanceOf(HTMLInputElement);
        expect(await start()).toMatchObject({ method: 'all', maxIter: 10, nRestarts: 20 });
        change('automatic');
        expect(select.selectedOptions[0]!.textContent).toBe('Per method');
        expect(await start()).toMatchObject({ method: 'all', maxIter: null });
        fireEvent.change(method, { target: { value: originalMethod } });
    } finally {
        run.mockRestore();
        view.unmount();
    }
});

it('lets only one Refinement copy write a design, including after Stop while its solver unwinds', async () => {
    const updateDesign = vi.fn();
    const context = { design: { id: 'writer-test', frontLayers: [], backLayers: [],
        meritOperands: [{ id: 'min', type: 'MNT', enabled: true, weight: 1, target: 5 }] },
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
    const progress = (i: number) => run.mock.calls[i]![3]?.onProgress?.({ design: { frontLayers: [], backLayers: [] } });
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
