import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { useWindowProgress } from '../../windowProgress.js';
import { releaseWindowCopy, WindowCopyProvider } from '../../windowSession.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { errorAnalysisSession } from './sessionState.js';
import { useErrorAnalysis } from './useErrorAnalysis.js';

const copyId = 'lifetime-monte-carlo';
const design = (id: string) => ({
    ...makeDefaultDesign(id, id),
    frontLayers: [{ id: 'film', material: 'builtin:TiO2', thickness: 100 }],
});
const first = design('first');
const second = design('second');
const samples = { nTrials: 1, seed: 1, trials: [{ i: 1, dThkF: [1] }] };
const spread = { x: [500], mean: [40], theory: [40], stdev: [0], envLower: [40], envUpper: [40], validCounts: [1] };

type Request = { runId: string; design?: { id: string } };
type Job = Request & { finish: (value: object) => void };
const runs: Job[] = [];
const views: Job[] = [];
const stopped: string[] = [];

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('electronAPI', {
        analysisEvaluate(operation: string, payload: Request) {
            if (operation === 'monteCarloStop') stopped.push(payload.runId);
            if (operation === 'monteCarloRun' || operation === 'monteCarloView') {
                const jobs = operation === 'monteCarloRun' ? runs : views;
                return new Promise<object>(finish => jobs.push({ ...payload, finish }));
            }
            return Promise.resolve(operation === 'monteCarloStop');
        },
    });
});

afterEach(() => {
    cleanup();
    releaseWindowCopy(copyId);
    vi.unstubAllGlobals();
    vi.useRealTimers();
    runs.length = views.length = stopped.length = 0;
});

function openWindow() {
    let visible = true;
    const wrapper = ({ children }: { children: ReactNode }) => createElement(WindowCopyProvider, { copyId },
        createElement(WindowVisibilityProvider, { visible }, children));
    const hook = renderHook(({ active }) => useErrorAnalysis({ design: active, evalMode: 'front', noLayersMessage: 'no layers' }),
        { wrapper, initialProps: { active: first } });
    return {
        ...hook,
        show(active: typeof first, selected: boolean) {
            visible = selected;
            hook.rerender({ active });
        },
        start: () => act(async () => {
            void hook.result.current.handleRun();
            await vi.advanceTimersByTimeAsync(0);
        }),
    };
}

it('keeps a stopped view idle through hidden design switches until the user retries it', async () => {
    const tool = openWindow();
    const title = renderHook(() => useWindowProgress(copyId));
    await tool.start();
    await act(async () => { runs[0]!.finish(samples); });
    act(() => tool.result.current.stop());
    await act(async () => { views[0]!.finish(spread); });
    expect(title.result.current).toBeNull();

    tool.show(first, false);
    tool.show(second, false);
    tool.show(first, false);
    expect(views).toHaveLength(1);
    expect(title.result.current).toBeNull();

    tool.show(first, true);
    expect(views).toHaveLength(1);
    act(() => tool.result.current.retryView!());
    expect(views).toHaveLength(2);
    expect(runs).toHaveLength(1);
    await act(async () => { views[1]!.finish(spread); });
    expect(tool.result.current.selectedView?.spread).toEqual(spread);
});

it('evaluates the newly selected design when the user returns to the tab', async () => {
    const tool = openWindow();
    tool.show(second, true);
    await tool.start();
    await act(async () => { runs[0]!.finish(samples); });
    act(() => tool.result.current.stop());
    await act(async () => { views[0]!.finish(spread); });
    tool.show(first, true);

    tool.show(second, false);
    expect(views).toHaveLength(1);
    tool.show(second, true);
    expect(views.map(view => view.design?.id)).toEqual([second.id, second.id]);
    await act(async () => { views[1]!.finish(spread); });
    expect(tool.result.current.selectedView?.spread).toEqual(spread);
});

it.each(['hidden on another design', 'between docking mounts'])('finishes the accepted sampling and view %s', async situation => {
    const tool = openWindow();
    const title = renderHook(() => useWindowProgress(copyId));
    await tool.start();
    if (situation === 'between docking mounts') tool.unmount();
    else tool.show(second, false);
    await act(async () => { runs[0]!.finish(samples); });
    expect(views.map(view => view.design?.id)).toEqual([first.id]);
    expect(title.result.current).toBe(0);
    await act(async () => { views[0]!.finish(spread); });
    expect(title.result.current).toBeNull();
    expect(errorAnalysisSession.peek(first, copyId).result?.viewResults?.[0]?.spread).toEqual(spread);
    expect(errorAnalysisSession.peek(second, copyId).result).toBeNull();
    const returned = situation === 'between docking mounts' ? openWindow() : tool;
    returned.show(first, true);
    expect(returned.result.current.selectedView?.spread).toEqual(spread);
    expect(stopped).toEqual([]);
    expect(views).toHaveLength(1);
});
