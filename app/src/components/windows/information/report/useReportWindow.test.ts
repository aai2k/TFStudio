import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign, type SavedDesign } from '../../../../utils/io/newDesign.js';
import { newBlock } from '../../../../utils/report/blocks.js';
import { useWindowProgress } from '../../windowProgress.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { reportSession } from './sessionState.js';
import { useReportWindow } from './useReportWindow.js';

afterEach(() => {
    cleanup();
    reportSession.reset();
    vi.unstubAllGlobals();
});

it('keeps the previous report intact and prevents export until the current design is ready', async () => {
    const copyId = 'report-progress';
    const first = { ...makeDefaultDesign(), name: 'First coating', frontLayers: [{ material: 'MgF2', thickness: 100 }] };
    const second = { ...makeDefaultDesign(), name: 'Second coating', frontLayers: [{ material: 'Ta2O5', thickness: 60 }] };
    const designs = { [first.id]: first, [second.id]: second };
    let activeDesignId = first.id;
    const wrapper = ({ children }: { children: ReactNode }) => {
        const state = { designs, activeDesignId };
        return createElement(DesignProvider, { ...state, onDesignChange: () => {}, getDesignState: () => state },
            createElement(WindowCopyProvider, { copyId }, children));
    };

    const worksheet = { rows: [], chips: [], xEnd: 100 };
    let finish!: () => void;
    const analysisEvaluate = vi.fn((_operation: string, { design }: { design: SavedDesign }) => {
        if (design.id === first.id) return Promise.resolve(worksheet);
        return new Promise(resolve => { finish = () => resolve(worksheet); });
    });
    let finishExport!: () => void;
    const saveReportHtml = vi.fn((_html: string, name: string) => new Promise(resolve => {
        finishExport = () => resolve({ success: true, path: name });
    }));
    vi.stubGlobal('electronAPI', { analysisEvaluate, saveReportHtml });
    reportSession.write(null, { blocks: [newBlock('title'), newBlock('worksheet')] }, copyId);
    const { result, rerender } = renderHook(() => ({ ...useReportWindow({ t: en }), titleProgress: useWindowProgress(copyId) }), { wrapper });
    await waitFor(() => expect(result.current.exportReady).toBe(true));
    const firstPage = result.current.html;
    expect(firstPage).toContain('First coating');

    activeDesignId = second.id;
    rerender();
    expect(result.current.exportReady).toBe(false);
    act(() => result.current.setDoc('title', 'Updated report'));
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(result.current.titleProgress).toBe('running');
    expect(result.current.html).toBe(firstPage);
    await act(async () => { await result.current.exportHtml(); });
    expect(saveReportHtml).not.toHaveBeenCalled();

    await act(async () => finish());
    await waitFor(() => expect(result.current.exportReady).toBe(true));
    expect(result.current.titleProgress).toBeNull();
    act(() => { void result.current.exportHtml(); });
    expect(result.current.titleProgress).toBe('running');
    await act(async () => finishExport());
    expect(result.current.titleProgress).toBeNull();
    expect(saveReportHtml).toHaveBeenCalledWith(expect.stringContaining('Updated report'), expect.any(String));
    expect(saveReportHtml.mock.calls[0]![0]).not.toContain('First coating');
});
