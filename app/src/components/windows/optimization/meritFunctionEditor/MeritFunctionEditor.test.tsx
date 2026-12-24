import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ContextType } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { useWindowProgressTitle } from '../../windowProgress.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { MeritFunctionEditor } from './MeritFunctionEditor.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it.each([false, true])('keeps merit values in place and shows slow updates only in the title (cone enabled: %s)', async enabled => {
    vi.useFakeTimers();
    const answers: Array<(value: unknown) => void> = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => answers.push(resolve)),
    });
    const answer = (mf: number) => ({ mf, omf: mf, computed: [mf], errors: [null], bandLevels: [null], chromas: [null], shares: [1] });
    const copyId = 'progress-' + enabled;
    const design = { ...makeDefaultDesign(), cone: { enabled, halfAngleDeg: 5, gridPoints: 3 },
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
    const editor = (thickness: number) => {
        const current = { ...design, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }] };
        const value = { design: current, isOptimizing: true, liveUpdate: true } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId={copyId}><MeritFunctionEditor c={getPalette()} t={en} /></WindowCopyProvider>
        </DesignContext.Provider>;
    };
    const { result } = renderHook(() => useWindowProgressTitle(copyId, 'Merit', en.windowChrome));
    const { rerender } = render(editor(100));
    const header = screen.getByRole('button', { name: en.meritFunctionEditor.wizard.title }).parentElement!;
    act(() => vi.advanceTimersByTime(75));
    expect(result.current.short).toBe('');
    await act(async () => answers.shift()!(answer(0)));
    const initial = header.textContent;
    expect(initial).toContain('0.000000');

    rerender(editor(120));
    act(() => vi.advanceTimersByTime(250));
    expect(header.textContent).toBe(initial);
    act(() => vi.advanceTimersByTime(150));
    expect(result.current.short).toBe('…');
    expect(header.textContent).toBe(initial);
    await act(async () => answers.shift()!(answer(3)));
    expect(header.textContent).toContain('3.000000');
    expect(result.current.short).toBe('');
});
