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


it('sends automatic, preset and custom cycle limits from the toolbar and F5', async () => {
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
    } finally {
        run.mockRestore();
        view.unmount();
    }
});
