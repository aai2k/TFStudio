import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { releaseWindowCopy, WindowCopyProvider } from '../../windowSession.js';
import { useWindowProgress } from '../../windowProgress.js';
import { useSurfacePlot } from './surfaceState.js';

const design = {
    ...makeDefaultDesign(),
    frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
};
const copyId = 'plot-engine-copy';
const wrapper = ({ children }: { children: ReactNode }) => createElement(WindowCopyProvider, { copyId }, children);
const openPlot = () => renderHook(() => useSurfacePlot(design, 'front'), { wrapper });

function mockBackend() {
    let finish = () => {};
    const analysisEvaluate = vi.fn(async (operation: string, payload: { points?: unknown[]; runId?: string }) => {
        if (operation === 'plotPointsRun') {
            return new Promise(resolve => {
                finish = () => resolve({ values: payload.points?.map(() => ({ R: 0.1 })) });
            });
        }
        if (operation === 'plotPointsProgress') return { done: 1, total: 4 };
        return true;
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    return { analysisEvaluate, complete: () => finish() };
}

afterEach(() => {
    cleanup();
    releaseWindowCopy(copyId);
    vi.unstubAllGlobals();
});

it('keeps the active surface, its progress, and its result through a docking remount', async () => {
    const { analysisEvaluate, complete } = mockBackend();
    const before = openPlot();
    act(() => before.result.current.computeSurfaceNow());
    await waitFor(() => expect(before.result.current.progress).toEqual({ done: 1, total: 4 }));
    before.unmount();
    const title = renderHook(() => useWindowProgress(copyId));
    expect(title.result.current).toBe(25);

    const after = openPlot();
    expect(after.result.current.computing).toBe(true);
    expect(after.result.current.progress).toEqual({ done: 1, total: 4 });
    expect(analysisEvaluate.mock.calls.filter(([operation]) => operation === 'plotPointsRun')).toHaveLength(1);
    expect(analysisEvaluate.mock.calls.some(([operation]) => operation === 'plotPointsStop')).toBe(false);

    await act(async () => complete());
    expect(after.result.current.computing).toBe(false);
    expect(after.result.current.surfaceResult?.ok).toBe(true);
    expect(title.result.current).toBeNull();
});

it('cancels the original surface job when its logical copy closes', async () => {
    const { analysisEvaluate, complete } = mockBackend();
    const plot = openPlot();
    act(() => plot.result.current.computeSurfaceNow());
    const run = analysisEvaluate.mock.calls.find(([operation]) => operation === 'plotPointsRun');
    expect(run?.[1].runId).toBeTruthy();
    plot.unmount();

    releaseWindowCopy(copyId);
    expect(analysisEvaluate).toHaveBeenCalledWith('plotPointsStop', { runId: run?.[1].runId });
    await act(async () => complete());
    expect(openPlot().result.current.surfaceResult).toBeNull();
});
