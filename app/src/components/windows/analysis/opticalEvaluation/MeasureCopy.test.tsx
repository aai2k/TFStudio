import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ContextType } from 'react';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { OpticalEvaluation } from './OpticalEvaluation.js';

vi.mock('./SpectrumChart.js', () => ({ SpectrumChart: () => null }));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('allows copying the final table and extrema only after their respective replies', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const writeText = vi.fn();
    const replies = new Map<string, (value: unknown) => void>();
    vi.stubGlobal('electronAPI', {
        clipboard: { writeText },
        analysisEvaluate: (operation: string) => new Promise(resolve => replies.set(operation, resolve)),
    });
    const answer = (operation: string, value: unknown) => act(async () => { replies.get(operation)!(value); });
    const spectrum = (peak: number) => [{ lambda: [500, 550, 600], series: [{ theta: 0, R: [.1, peak, .1] }] }];
    const measurement = (value: number) => ({ levels: [], extrema: [{ nm: 550, value, peak: true }] });
    const initial = { ...makeDefaultDesign(), frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }] };
    const final = { ...initial, frontLayers: [{ ...initial.frontLayers[0]!, thickness: 120 }] };
    const plot = (design: typeof initial, isOptimizing: boolean) => <DesignContext.Provider value={{
        design, isOptimizing, liveUpdate: false, evalMode: 'front',
    } as unknown as ContextType<typeof DesignContext>}>
        <WindowCopyProvider copyId="oe-measure-copy"><OpticalEvaluation c={getPalette()} t={en}/></WindowCopyProvider>
    </DesignContext.Provider>;
    const { rerender } = render(plot(initial, false));
    await answer('opticalSpectra', spectrum(.4));
    fireEvent.click(screen.getByText(en.opticalEval.rowCount(3)));
    const body = screen.getByRole('table').querySelector('tbody')!;
    const words = en.opticalEval.measurement;
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    click(words.measure);
    click(words.fields);
    fireEvent.click(screen.getByRole('checkbox', { name: words.extrema }));
    click(words.fields);
    await answer('bandMeasurements', measurement(.4));
    fireEvent.click(screen.getByTitle(words.extremaTip));
    const copy = screen.getByRole<HTMLButtonElement>('button', { name: words.copy });
    expect(copy.disabled).toBe(false);
    rerender(plot(initial, true));
    expect(copy.disabled).toBe(true);
    expect(body.hasAttribute('inert')).toBe(true);
    rerender(plot(final, false));
    expect(copy.disabled).toBe(true);
    expect(body.hasAttribute('inert')).toBe(true);
    fireEvent.click(copy);
    expect(writeText).not.toHaveBeenCalled();
    await answer('opticalSpectra', spectrum(.8));
    expect(body.hasAttribute('inert')).toBe(false);
    expect(screen.queryByRole('button', { name: words.copy })).toBeNull();
    await answer('bandMeasurements', measurement(.8));
    fireEvent.click(screen.getByTitle(words.extremaTip));
    await act(async () => { click(words.copy); });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('550\t80'));
});
