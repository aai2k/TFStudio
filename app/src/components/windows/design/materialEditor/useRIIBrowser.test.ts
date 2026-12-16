import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { clearCatalogCache, fetchMaterial } from '../../../../utils/materials/riiDatabase.js';
import { useRIIBrowser } from './useRIIBrowser.js';
import { renderRiiRightPanel } from './riiRightPanel.js';
import { probeSession } from './sessionState.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import type { Palette } from '../../../../constants/colorPalettes.js';

afterEach(() => {
    cleanup();
    probeSession.reset();
    clearCatalogCache();
    vi.unstubAllGlobals();
});

it('keeps 1000 nm across author pages while reading the new index', async () => {
    vi.stubGlobal('electronAPI', {
        riiReadLocal: async (path: string) => ({
            success: true, data: path === 'catalog-nk.yml' ? [] : {
                DATA: [{ type: 'tabulated n', data: path.endsWith('first.yml') ? '0.5 1.5\n1.5 1.5' : '0.5 1.6\n1.5 1.6' }],
            },
        }),
        riiGetStatus: async () => ({ hasLocal: true }),
    });
    const { result } = renderHook(() => useRIIBrowser({ c: getPalette(), t: en }));
    const panel = render(renderRiiRightPanel(result.current));
    async function select(page: string, n: number) {
        act(() => result.current.handleSelectResult({
            shelf: 's', shelfName: 'Shelf', book: 'b', bookName: 'Glass', page, pageName: page, dataPath: 'test/nk/' + page + '.yml',
        }));
        panel.rerender(renderRiiRightPanel(result.current));
        await waitFor(() => expect(result.current.mat?.tableNK?.[0]?.[1]).toBe(n));
        panel.rerender(renderRiiRightPanel({ ...result.current, sampleTab: 'table' }));
    }
    const probe = () => screen.getByLabelText<HTMLInputElement>(en.materialEditor.nkAtLabel);
    await select('first', 1.5);
    fireEvent.change(probe(), { target: { value: '1000' } });
    expect(screen.getByText('n = 1.50000000')).toBeTruthy();
    await select('second', 1.6);
    expect(probe().value).toBe('1000');
    expect(screen.getByText('n = 1.60000000')).toBeTruthy();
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
