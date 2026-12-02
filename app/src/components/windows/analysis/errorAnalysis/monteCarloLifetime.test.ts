import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { announceRefreshAll } from '../../../../state/refreshAll.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { useWindowProgress } from '../../windowProgress.js';
import { releaseWindowCopy, WindowCopyProvider } from '../../windowSession.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { errorAnalysisSession } from './sessionState.js';
import { useErrorAnalysis } from './useErrorAnalysis.js';

const copyId = 'lifetime-monte-carlo';
const otherCopy = 'other-monte-carlo';
const design = (id: string) => ({
    ...makeDefaultDesign(id, id),
    frontLayers: [{ id: 'film', material: 'builtin:TiO2', thickness: 100 }],
});
const first = design('first');
const second = design('second');
const samples = { nTrials: 1, seed: 1, trials: [{ i: 1, dThkF: [1] }] };
const spread = { x: [500], mean: [40], theory: [40], stdev: [0], envLower: [40], envUpper: [40], validCounts: [1] };

type Request = { runId: string; design?: Pick<typeof first, 'id' | 'frontLayers'>; options?: { seed?: number; nTrials?: number } };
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
    releaseWindowCopy(otherCopy);
    vi.unstubAllGlobals();
    vi.useRealTimers();
    runs.length = views.length = stopped.length = 0;
});

function openWindow(id = copyId, initial = first) {
    let visible = true;
    const wrapper = ({ children }: { children: ReactNode }) => createElement(WindowCopyProvider, { copyId: id },
        createElement(WindowVisibilityProvider, { visible }, children));
    const hook = renderHook(({ active }) => useErrorAnalysis({ design: active, evalMode: 'front', noLayersMessage: 'no layers' }),
        { wrapper, initialProps: { active: initial } });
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

it('refreshes completed trials against the current design without restarting a pending job', async () => {
    const tool = openWindow();
    const refresh = async () => {
        act(() => { announceRefreshAll([first.id]); });
        await act(() => vi.advanceTimersByTimeAsync(0));
    };
    act(() => {
        tool.result.current.setSeed(18);
        tool.result.current.setNTrials(1);
    });
    await refresh();
    expect(runs).toHaveLength(0);

    await tool.start();
    await refresh();
    expect(runs).toHaveLength(1);
    await act(async () => { runs[0]!.finish(samples); });
    await refresh();
    expect(runs).toHaveLength(1);
    expect(stopped).toEqual([]);
    await act(async () => { views[0]!.finish(spread); });
    const original = tool.result.current.result!.snapshot;

    const changed = { ...first, frontLayers: [{ ...first.frontLayers[0]!, thickness: 120 }] };
    tool.show(changed, true);
    await refresh();
    expect(runs).toHaveLength(2);
    expect(runs[1]).toMatchObject({ design: changed, options: { seed: 18, nTrials: 1 } });
    expect(original.design.frontLayers?.[0]?.thickness).toBe(100);
    await refresh();
    expect(runs).toHaveLength(2);

    await act(async () => { runs[1]!.finish(samples); });
    await act(async () => { views[1]!.finish(spread); });
    expect(tool.result.current.result?.snapshot.design.frontLayers?.[0]?.thickness).toBe(120);
    expect(stopped).toEqual([]);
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

function evict(id: string) {
    act(() => { window.dispatchEvent(new CustomEvent('tfstudio:design-evict', { detail: { id } })); });
}

it.each(['sampling', 'view evaluation'])('stops %s for the removed design while its window is unmounted', async phase => {
    const owner = openWindow();
    const other = openWindow(otherCopy, second);
    const title = renderHook(() => useWindowProgress(copyId));
    const otherTitle = renderHook(() => useWindowProgress(otherCopy));
    await owner.start();
    await other.start();
    if (phase === 'view evaluation') await act(async () => { runs[0]!.finish(samples); });
    const job = phase === 'view evaluation' ? views[0]! : runs[0]!;
    owner.unmount();
    expect(stopped).toEqual([]);
    expect(title.result.current).toBe(0);

    evict(first.id);
    expect(stopped).toEqual([job.runId]);
    expect(title.result.current).toBeNull();
    expect(otherTitle.result.current).toBe(0);
    await act(async () => { job.finish(phase === 'view evaluation' ? spread : samples); });
    expect(errorAnalysisSession.valuesForCopies(first, 'result')).toEqual([]);
    expect(views.filter(view => view.design?.id === first.id)).toHaveLength(phase === 'view evaluation' ? 1 : 0);

    await act(async () => { runs[1]!.finish(samples); });
    const remaining = views.at(-1)!;
    expect(remaining.design?.id).toBe(second.id);
    await act(async () => { remaining.finish(spread); });
    expect(other.result.current.selectedView?.spread).toEqual(spread);
    expect(otherTitle.result.current).toBeNull();
    expect(stopped).toEqual([job.runId]);
});

it('drops sampling removed before it reaches the worker', async () => {
    const tool = openWindow();
    const title = renderHook(() => useWindowProgress(copyId));
    act(() => { void tool.result.current.handleRun(); });
    evict(first.id);
    tool.unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(runs).toEqual([]);
    expect(title.result.current).toBeNull();
    expect(errorAnalysisSession.valuesForCopies(first, 'result')).toEqual([]);
});

it('cannot start a view from an evicted result while its panel is still mounted', async () => {
    const tool = openWindow();
    const title = renderHook(() => useWindowProgress(copyId));
    await tool.start();
    await act(async () => { runs[0]!.finish(samples); });
    act(() => tool.result.current.stop());
    await act(async () => { views[0]!.finish(spread); });
    await tool.start();

    evict(first.id);
    expect(views).toHaveLength(1);
    expect(title.result.current).toBeNull();
    tool.unmount();
    await act(async () => { runs[1]!.finish(samples); });
    expect(errorAnalysisSession.valuesForCopies(first, 'result')).toEqual([]);
});
