import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { useExportActions } from './reportActions.js';

afterEach(() => vi.unstubAllGlobals());

const W = en.report.window;
const props = {
    W, html: '<section data-block="layers"><table><tr><td>TiO2</td><td>50</td></tr></table></section>',
    doc: { title: 'Summary' }, items: [], paper: 'A4', tr: {}, branding: {}, meta: {},
};

it('offers HTML without desktop PDF and reports the downloaded file name', async () => {
    const saveReportHtml = vi.fn(async () => ({ success: true, path: 'Summary.html' }));
    vi.stubGlobal('electronAPI', { saveReportHtml });
    const setStatus = vi.fn();
    const { result } = renderHook(() => useExportActions({ ...props, setStatus }));

    expect(result.current.exportPdf).toBeUndefined();
    await act(() => result.current.exportHtml());
    expect(saveReportHtml).toHaveBeenCalledWith(props.html, 'Summary.html');
    expect(setStatus).toHaveBeenLastCalledWith({ kind: 'ok', msg: `${W.saved}: Summary.html` });
});

it('offers the desktop clipboard even without browser clipboard access', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('electronAPI', { clipboard: { writeText } });
    vi.stubGlobal('navigator', {});
    const setStatus = vi.fn();
    const { result } = renderHook(() => useExportActions({ ...props, setStatus }));
    await act(() => result.current.copyTables!());
    expect(writeText).toHaveBeenCalledWith('TiO2\t50');
    expect(setStatus).toHaveBeenLastCalledWith({ kind: 'ok', msg: W.copied });
});

it.each(['desktop', 'web'])('reports rejected %s clipboard writes', async platform => {
    const desktop = platform === 'desktop';
    const writeText = vi.fn().mockRejectedValue(desktop ? 'Denied' : new Error('Denied'));
    vi.stubGlobal(desktop ? 'electronAPI' : 'navigator', { clipboard: { writeText } });
    const setStatus = vi.fn();
    const { result } = renderHook(() => useExportActions({ ...props, setStatus }));
    await act(() => result.current.copyTables!());
    expect(setStatus).toHaveBeenLastCalledWith({ kind: 'err', msg: W.exportFailed('Denied') });
});
