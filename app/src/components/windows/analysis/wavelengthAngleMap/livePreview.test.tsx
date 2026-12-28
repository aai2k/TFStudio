import type { ContextType, PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { OPTIMIZATION_PREVIEW_MS } from '../../../../state/useLiveDesign.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { environmentChoiceSession } from '../chrome/environmentChoice.js';
import { useWavelengthAngleMap } from './useWavelengthAngleMap.js';
import { wavelengthAngleMapSession } from './sessionState.js';
import { WavelengthAngleMap } from './WavelengthAngleMap.js';

vi.mock('../plotEngine/charts.js', () => ({
    SurfaceChart: ({ result }: { result: { z: number[][] } | null }) =>
        <output aria-label="Map">{result && JSON.stringify(result.z)}</output>,
}));

afterEach(() => {
    cleanup();
    wavelengthAngleMapSession.reset();
    environmentChoiceSession.reset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function mapReplies() {
    const replies = new Map<number, (values: number[]) => void>();
    const writeText = vi.fn();
    const starts: number[] = [];
    const stop = vi.fn(() => true);
    vi.stubGlobal('electronAPI', {
        clipboard: { writeText },
        analysisEvaluate: async (operation: string, payload: { designs: { frontLayers: { thickness: number }[] }[] }) => {
            if (operation === 'plotPointsStop') return stop();
            if (operation !== 'plotPointsRun') return { done: 1, total: 4 };
            return new Promise(resolve => {
                const thickness = payload.designs[0]!.frontLayers[0]!.thickness;
                starts.push(thickness);
                replies.set(thickness, values => resolve({ values: values.map(R => ({ R })) }));
            });
        },
    });
    const answer = (thickness: number, values: number[]) => act(async () => {
        expect(replies.has(thickness)).toBe(true);
        replies.get(thickness)!(values);
        replies.delete(thickness);
    });
    const finishLateReplies = () => act(async () => {
        replies.forEach(resolve => resolve([.01, .02, .03, .04]));
    });
    return { answer, finishLateReplies, writeText, starts, stop };
}

const sample = () => act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));
const button = () => screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
const body = () => screen.getByRole('table').querySelector('tbody')!;

function expectMap(grid: number[][], readOnly: boolean) {
    expect(screen.getByLabelText('Map').textContent).toBe(JSON.stringify(grid));
    const cells = Array.from(body().querySelectorAll('td:last-child'), cell => cell.textContent);
    expect(cells).toEqual(grid.flat().map(value => value.toFixed(6)));
    expect(Boolean(body().closest('[inert]'))).toBe(readOnly);
    expect(button().disabled).toBe(readOnly);
}

it.each([false, true])('shows a slow live map and copies only the final grid, pre-run map %s', async hadMap => {
    vi.useFakeTimers();
    const { answer, finishLateReplies, writeText, starts, stop } = mapReplies();
    const initial = makeDefaultDesign();
    wavelengthAngleMapSession.write(initial, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45, showTable: true,
    });
    const show = (thickness: number, isOptimizing = true) => {
        const design = { ...initial, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }] };
        const value = { design, isOptimizing, liveUpdate: true, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}><WavelengthAngleMap c={getPalette()} t={en} /></DesignContext.Provider>;
    };
    const { rerender } = render(hadMap ? show(90, false) : show(100));
    if (hadMap) {
        const previous = [[.05, .06], [.07, .08]];
        await sample();
        await answer(90, previous.flat());
        expectMap(previous, false);
        rerender(show(100));
        expectMap(previous, true);
    }
    await sample();
    for (const thickness of [110, 120, 130]) {
        rerender(show(thickness));
        await sample();
    }
    expect(starts).toEqual(hadMap ? [90, 100] : [100]);
    expect(stop).not.toHaveBeenCalled();
    const preview = [[.1, .2], [.3, .4]];
    await answer(100, preview.flat());
    expectMap(preview, true);
    await sample();
    expect(starts.slice(-2)).toEqual([100, 130]);
    rerender(show(140));
    await sample();
    expectMap(preview, true);

    rerender(show(147.75, false));
    expectMap(preview, true);
    await sample();
    expectMap(preview, true);
    expect(stop).toHaveBeenCalled();
    expect(starts.slice(-2)).toEqual([130, 147.75]);
    const final = [[.57891234, .6], [.7, .8]];
    await answer(147.75, final.flat());
    expectMap(final, false);
    await finishLateReplies();
    expectMap(final, false);
    fireEvent.click(button());
    await act(async () => { fireEvent.click(screen.getByText(en.dataTable.copyCsv)); });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(
        '\n500,0,0.57891234\n550,0,0.6\n500,45,0.7\n550,45,0.8',
    ));
});

function liveMap() {
    vi.useFakeTimers();
    const backend = mapReplies();
    const initial = makeDefaultDesign();
    wavelengthAngleMapSession.write(initial, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    let visible = true;
    const context = (thickness: number, revision = 0) => {
        const design = { ...initial, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }],
            environments: [{ id: 'base' }, { id: 'wet', incidentMedium: 'builtin:H2O' }] };
        return { design, isOptimizing: true, liveUpdate: true, getDesignRevision: () => revision,
            evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
    };
    let value = context(100);
    const wrapper = ({ children }: PropsWithChildren) => <DesignContext.Provider value={value}>
        <WindowVisibilityProvider visible={visible}>{children}</WindowVisibilityProvider>
    </DesignContext.Provider>;
    const { result, rerender, unmount } = renderHook(useWavelengthAngleMap, { wrapper });
    const update = async (nm: number, shown: boolean, revision = 0) => {
        visible = shown;
        value = context(nm, revision);
        rerender();
        await sample();
    };
    return { ...backend, result, update, unmount };
}

it('finishes the active preview while hidden and skips all waiting samples on return', async () => {
    const { starts, stop, answer, update, result } = liveMap();
    await sample();
    await update(120, true);
    await update(130, false);
    await answer(100, [.1, .2, .3, .4]);
    await update(140, false);
    expect(starts).toEqual([100]);
    expect(stop).not.toHaveBeenCalled();
    await update(160, true);
    expect(result.current.plotDesign.frontLayers[0]!.thickness).toBe(100);
    expect(starts).toEqual([100, 160]);
    await answer(160, [.5, .6, .7, .8]);
    expect(result.current.plotDesign.frontLayers[0]!.thickness).toBe(160);
    expect(result.current.pending).toBe(false);
});

it('cancels incompatible previews but lets a style change reuse the active calculation', async () => {
    const { starts, stop, update, result, unmount } = liveMap();
    await sample();
    act(() => result.current.set('render', 'surface'));
    await sample();
    expect(stop).not.toHaveBeenCalled();
    act(() => result.current.environment.setChoice('wet'));
    await sample();
    expect(stop).toHaveBeenCalled();
    expect(result.current.shownDesign.incidentMedium).toBe('builtin:H2O');
    // Spinner repeats are manual edits, even while the optimizer is running.
    for (const end of [560, 570, 580]) {
        act(() => result.current.set('lambdaEnd', end));
        await act(() => vi.advanceTimersByTimeAsync(50));
    }
    expect(starts).toHaveLength(2);
    act(() => result.current.set('channel', 'T'));
    await sample();
    await update(125, true, 1);
    expect(starts).toEqual([100, 100, 100, 125]);
    stop.mockClear();
    unmount();
    expect(stop).toHaveBeenCalled();
});
