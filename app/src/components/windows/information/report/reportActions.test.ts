import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { useExportActions } from './reportActions.js';

afterEach(() => vi.unstubAllGlobals());

const W = en.report.window;
const props = {
    W, html: '<table><tr><td>Report</td></tr></table>',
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

it('reports when clipboard access was rejected', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } });
    const setStatus = vi.fn();
    const { result } = renderHook(() => useExportActions({ ...props, setStatus }));
    await act(() => result.current.copyTables!());
    expect(setStatus).toHaveBeenLastCalledWith({ kind: 'err', msg: W.exportFailed('Denied') });
});
