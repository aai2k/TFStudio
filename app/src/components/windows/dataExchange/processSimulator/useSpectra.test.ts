import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSpectra } from './useSpectra.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';

const design = makeDefaultDesign('Deposition');
const setup = { activeSide: 'front', secondSurface: 'bare', quantity: 'T', aoi: 0,
    polarization: 'avg', lambdaStart: 400, lambdaEnd: 500, lambdaStep: 100 } as Parameters<typeof useSpectra>[1];
const deposition = (frac = 0) => ({ N: 1, layerIdx: 0, frac }) as Parameters<typeof useSpectra>[2];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function deferredBackend() {
    const calls: { op: string; args: { frac?: number }; resolve: (value: object) => void }[] = [];
    vi.stubGlobal('electronAPI', { analysisEvaluate: (op: string, args: { frac?: number }) =>
        new Promise(resolve => calls.push({ op, args, resolve })) });
    async function answer(op: string, value: object) {
        await waitFor(() => expect(calls.some(call => call.op === op)).toBe(true));
        const [call] = calls.splice(calls.findIndex(item => item.op === op), 1);
        await act(async () => call!.resolve(value));
    }
    return { calls, answer };
}

it('clears the old run and draws the live response on its own run grid', async () => {
    const { answer, calls } = deferredBackend();
    const { result, rerender } = renderHook(({ range }) => useSpectra(design, range, deposition()), { initialProps: { range: setup } });
    await answer('processSteps', { lambda: [400, 500], baseline: [40, 50], steps: [] });
    await answer('processLive', { values: [41, 51] });
    expect(result.current.liveSpec).toEqual({ lambda: [400, 500], values: [41, 51] });
    expect(result.current.pending).toBe(false);

    rerender({ range: { ...setup, lambdaStart: 800, lambdaEnd: 1000 } });
    expect(result.current.pending).toBe(true);
    expect(result.current.liveSpec).toBeNull();
    expect(result.current.baselineSpec).toBeNull();
    expect(calls.map(call => call.op)).toEqual(['processSteps']);
    await answer('processSteps', { lambda: [800, 900, 1000], baseline: [80, 90, 100], steps: [] });
    expect(result.current.pending).toBe(true);
    await answer('processLive', { values: [81, 91, 101] });
    expect(result.current.liveSpec).toEqual({ lambda: [800, 900, 1000], values: [81, 91, 101] });
    expect(result.current.pending).toBe(false);

    rerender({ range: { ...setup, lambdaStart: 1100, lambdaEnd: 1000 } });
    expect(result.current.pending).toBe(false);
    expect(result.current.liveSpec).toBeNull();
    expect(result.current.baselineSpec).toBeNull();
    expect(result.current.lambdas).toEqual([]);
});

it('publishes completed playback frames and skips requests for superseded positions', async () => {
    const { answer, calls } = deferredBackend();
    const { result, rerender } = renderHook(({ frac }) => useSpectra(design, setup, deposition(frac)), { initialProps: { frac: 0 } });
    await answer('processSteps', { lambda: [400, 500], baseline: [40, 50], steps: [] });
    await waitFor(() => expect(calls.map(call => call.args.frac)).toEqual([0]));
    rerender({ frac: 0.1 });
    rerender({ frac: 0.2 });
    expect(calls.map(call => call.args.frac)).toEqual([0]);
    await answer('processLive', { values: [41, 51] });
    expect(result.current.liveSpec?.values).toEqual([41, 51]);
    expect(calls.map(call => call.args.frac)).toEqual([0.2]);

    rerender({ frac: 0.3 });
    await answer('processLive', { values: [42, 52] });
    expect(result.current.liveSpec?.values).toEqual([42, 52]);
    expect(calls.map(call => call.args.frac)).toEqual([0.3]);
    await answer('processLive', { values: [43, 53] });
    expect(result.current.liveSpec?.values).toEqual([43, 53]);
});

it('finishes the active frame in the background and draws the latest position on return', async () => {
    const { answer, calls } = deferredBackend();
    let visible = true;
    const { result, rerender } = renderHook(({ frac }) => useSpectra(design, setup, deposition(frac)), {
        initialProps: { frac: 0 },
        wrapper: ({ children }: { children: ReactNode }) => createElement(WindowVisibilityProvider, { visible }, children),
    });
    await answer('processSteps', { lambda: [400, 500], baseline: [40, 50], steps: [] });
    await waitFor(() => expect(calls.map(call => call.args.frac)).toEqual([0]));

    rerender({ frac: 0.1 });
    visible = false;
    rerender({ frac: 0.2 });
    await answer('processLive', { values: [41, 51] });
    expect(result.current.liveSpec?.values).toEqual([41, 51]);
    expect(calls).toEqual([]);

    rerender({ frac: 0.3 });
    expect(calls).toEqual([]);
    visible = true;
    rerender({ frac: 0.3 });
    await waitFor(() => expect(calls.map(call => call.args.frac)).toEqual([0.3]));
    await answer('processLive', { values: [42, 52] });
    expect(result.current.liveSpec?.values).toEqual([42, 52]);
});
