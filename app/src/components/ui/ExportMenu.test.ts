import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCsvExport } from './ExportMenu.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function clipboard(writeText?: (text: string) => Promise<void>) {
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: writeText ? { writeText } : undefined } }));
}

it('confirms a CSV copy only after the clipboard write resolves', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const write = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    clipboard(write);
    const { result } = renderHook(() => useCsvExport(() => 'x,y\n1,2', () => 'file.csv'));
    const copied = result.current.copyCSV();
    expect(write).toHaveBeenCalledWith('x,y\n1,2');
    expect(result.current.copied).toBe(false);
    await act(async () => { finish(); await copied; });
    expect(result.current.copied).toBe(true);
    act(() => vi.advanceTimersByTime(1500));
    expect(result.current.copied).toBe(false);
});

it.each([undefined, () => Promise.reject(new Error('Clipboard denied'))])(
    'does not confirm a copy when the clipboard is unavailable or rejects the write', async write => {
        clipboard(write);
        const { result } = renderHook(() => useCsvExport(() => 'x,y\n1,2', () => 'file.csv'));
        await act(() => result.current.copyCSV());
        expect(result.current.copied).toBe(false);
    },
);
