import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAnalysisJob } from './useAnalysisJob.js';

const host = window as unknown as { electronAPI?: object };
afterEach(() => {
    vi.useRealTimers();
    delete host.electronAPI;
});

it('retries a stop that precedes registration and discards a late completed analysis', async () => {
    vi.useFakeTimers();
    let finish: (result: unknown) => void = () => {};
    let registered = false;
    const calls: { operation: string; runId: string }[] = [];
    host.electronAPI = { analysisEvaluate: async (operation: string, payload: { runId: string }) => {
        calls.push({ operation, runId: payload.runId });
        if (operation === 'monitoringRun') return new Promise(resolve => { finish = resolve; });
        return registered;
    } };
    const { result } = renderHook(() => useAnalysisJob<{ layers: number[]; stopped?: boolean }>('monitoring'));
    act(() => { void result.current.start({}, 2); });
    expect(result.current.progress).toEqual({ done: 0, total: 2 });
    act(() => result.current.stop());
    registered = true;
    await act(() => vi.advanceTimersByTimeAsync(110));
    const id = calls[0]!.runId;
    expect(calls.filter(call => call.operation === 'monitoringStop')).toEqual([
        { operation: 'monitoringStop', runId: id }, { operation: 'monitoringStop', runId: id },
    ]);
    await act(async () => finish({ layers: [60, 80] }));
    expect(result.current).toMatchObject({ busy: false, result: null });
    const count = calls.length;
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toHaveLength(count);
});
