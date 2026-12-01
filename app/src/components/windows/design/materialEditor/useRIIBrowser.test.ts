import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { clearCatalogCache, fetchMaterial } from '../../../../utils/materials/riiDatabase.js';
import { useRIIBrowser } from './useRIIBrowser.js';
import type { Palette } from '../../../../constants/colorPalettes.js';

afterEach(() => {
    clearCatalogCache();
    vi.unstubAllGlobals();
});

it('refreshes the selected material from the new mirror', async () => {
    let updated = false;
    const riiReadLocal = vi.fn(async (local: string) => ({
        success: true,
        data: local === 'catalog-nk.yml' ? [] : {
            DATA: [{ type: 'tabulated n', data: updated ? '0.4 1.6\n0.7 1.6' : '0.4 1.5\n0.7 1.5' }],
        },
    }));
    vi.stubGlobal('electronAPI', {
        riiReadLocal, riiGetStatus: async () => ({ hasLocal: true }),
        riiUpdate: async () => { updated = true; return { success: true }; },
    });
    const selection = { shelf: 's', shelfName: 'Shelf', book: 'b', bookName: 'Book', page: 'p', pageName: 'Page', dataPath: 'test/nk/revision.yml' };
    const { result } = renderHook(() => useRIIBrowser({ c: {} as Palette, t: en }));
    act(() => result.current.handleSelectResult(selection));
    await waitFor(() => expect(result.current.mat?.tableNK?.[0]?.[1]).toBe(1.5));
    await act(async () => { await result.current.handleUpdate(); });
    await waitFor(() => expect(result.current.mat?.tableNK?.[0]?.[1]).toBe(1.6));
    expect(result.current.selected).toBe(selection);
    expect(riiReadLocal.mock.calls.filter(([path]) => path !== 'catalog-nk.yml')).toHaveLength(2);
});

it('keeps a page read started before an update out of the refreshed cache', async () => {
    const dataPath = 'test/nk/fresh.yml';
    const old = { success: true, data: { DATA: [{ type: 'tabulated n', data: '0.5 1.5' }] } };
    const next = { success: true, data: { DATA: [{ type: 'tabulated n', data: '0.5 1.6' }] } };
    let readDone!: (value: typeof old) => void;
    vi.stubGlobal('electronAPI', {
        riiReadLocal: vi.fn(() => Promise.resolve(next))
            .mockImplementationOnce(() => new Promise(resolve => { readDone = resolve; })),
    });
    const reading = fetchMaterial(dataPath);
    clearCatalogCache();
    readDone(old);
    expect((await reading).tableNK?.[0]?.[1]).toBe(1.5);
    expect((await fetchMaterial(dataPath)).tableNK?.[0]?.[1]).toBe(1.6);
});
