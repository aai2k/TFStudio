import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { markProvisional, useSpecificationResults } from './useSpecificationResults.js';
import { useSpecVerdictResults } from '../../../SpecVerdict.js';
import { DesignContext } from '../../../../state/DesignContext.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { makeQualifier } from '../../../../utils/synthesis/qualifiers.js';
import { useSpecificationState } from './useSpecificationState.js';
import type { ContextType, ReactNode } from 'react';

const live = vi.hoisted(() => ({ design: { id: 'test', referenceWavelength: 550 }, preview: true }));
vi.mock('../../../../state/useLiveDesign.js', () => ({
    OPTIMIZATION_PREVIEW_MS: 250,
    useLiveDesign: () => live,
}));

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    live.design = { id: 'test', referenceWavelength: 550 };
    live.preview = true;
});

const checks = [{ id: 'check', kind: 'T_AVG', enabled: true, flag: 1 }];

it.each(['FWHM', 'EDGE_LAMBDA'])('marks a live %s check when its step differs from 0.1 nm', kind => {
    const reading = { value: 5, pass: true };
    const flags = [undefined, 1, 2, -0.1, 3];
    expect(markProvisional(flags.map(flag => ({ kind, flag })), flags.map(() => reading)))
        .toEqual([reading, { ...reading, provisional: true }, reading, reading, { ...reading, provisional: true }]);
});

function controlledBackend() {
    const calls: { operation: string; coarse: boolean; wavelength: number; reply: (value: unknown) => void }[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: (operation: string, { coarse, design }: { coarse: boolean; design: typeof live.design }) =>
            new Promise(resolve => calls.push({ operation, coarse, wavelength: design.referenceWavelength, reply: resolve })),
    });
    const finish = (index: number, value: number) =>
        act(async () => calls[index]!.reply([{ value, pass: true }]));
    return { calls, finish };
}

it('opens and returns to a design without saved checks', async () => {
    live.preview = false;
    const { calls, finish } = controlledBackend();
    const empty = makeDefaultDesign('New Design', 'empty');
    const checked = { ...makeDefaultDesign('Witness', 'witness'), qualifiers: [makeQualifier({ kind: 'T_AVG' })] };
    const updateDesign = vi.fn();
    const { result, rerender } = renderHook(
        (design: Parameters<typeof useSpecificationState>[0]['design']) => useSpecificationState({ design, updateDesign }),
        { initialProps: empty },
    );
    expect(result.current.qualifiers).toEqual([]);
    expect(result.current.results).toEqual([]);
    expect(calls).toHaveLength(0);

    rerender(checked);
    expect(calls).toHaveLength(1);
    await finish(0, 0.95);
    expect(result.current.results).toEqual([{ value: 0.95, pass: true }]);

    rerender(empty);
    expect(result.current.qualifiers).toEqual([]);
    expect(result.current.results).toEqual([]);
    expect(calls).toHaveLength(1);
});

it('shows coarse results during a run with only one sample in flight, then switches to the fine result', async () => {
    vi.useFakeTimers();
    const { calls, finish } = controlledBackend();
    const { result, rerender } = renderHook(() => useSpecificationResults(checks));
    expect(calls[0]).toMatchObject({ operation: 'qualifierChecks', coarse: true, wavelength: 550 });
    expect(result.current[0]?.value).toBeNull();
    live.design = { ...live.design, referenceWavelength: 570 };
    rerender();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(calls).toHaveLength(1);
    await finish(0, 0.9);
    expect(result.current[0]).toMatchObject({ value: 0.9, provisional: true });
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(calls[1]).toMatchObject({ coarse: true, wavelength: 570 });
    expect(result.current[0]?.value).toBe(0.9);
    await finish(1, 0.8);
    expect(result.current[0]?.value).toBe(0.8);
    live.preview = false;
    rerender();
    expect(calls[2]).toMatchObject({ coarse: false, wavelength: 570 });
    await finish(2, 0.85);
    expect(result.current[0]).toEqual({ value: 0.85, pass: true });
});

it('restores a coarse tolerance verdict while a run is in progress', async () => {
    const { calls, finish } = controlledBackend();
    const designs = [{ ...live.design, qualifiers: checks }];
    const recipe = {};
    const context = { isOptimizing: true } as ContextType<typeof DesignContext>;
    const { result } = renderHook(() => useSpecVerdictResults(designs, recipe), {
        wrapper: ({ children }: { children: ReactNode }) =>
            createElement(DesignContext.Provider, { value: context }, children),
    });
    expect(calls[0]).toMatchObject({ coarse: true });
    await finish(0, 0.91);
    expect(result.current[0]?.[0]).toMatchObject({ value: 0.91, pass: true, provisional: true });
});

it('holds coarse samples until selection returns without interrupting an active evaluation', async () => {
    vi.useFakeTimers();
    const { calls, finish } = controlledBackend();
    let visible = true;
    const { result, rerender } = renderHook(() => useSpecificationResults(checks), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(WindowVisibilityProvider, { visible }, children),
    });
    live.design = { ...live.design, referenceWavelength: 560 };
    rerender();
    visible = false;
    live.design = { ...live.design, referenceWavelength: 570 };
    rerender();

    await finish(0, 0.9);
    expect(result.current[0]?.value).toBe(0.9);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(calls).toHaveLength(1);

    visible = true;
    rerender();
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ coarse: true, wavelength: 570 });
    await finish(1, 0.8);
    expect(result.current[0]?.value).toBe(0.8);
});
