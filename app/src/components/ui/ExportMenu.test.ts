import { createElement as h, type ContextType } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ExportMenu, useCsvExport } from './ExportMenu.js';
import { ResultsGrid, ResultsSection } from './ResultsSection.js';
import { getPalette } from '../../constants/colorPalettes.js';
import { DesignContext } from '../../state/DesignContext.js';
import { ExportBar } from '../windows/information/report/ExportBar.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it.each(['analysis', 'report'])('keeps %s export disabled between live optimizer results', kind => {
    const c = getPalette();
    const run = vi.fn();
    const menu = (isOptimizing: boolean, enabled: boolean) => h(DesignContext.Provider, {
        value: { isOptimizing } as ContextType<typeof DesignContext>,
    }, kind === 'report'
        ? h(ExportBar, { c, enabled, summary: '', onHtml: run,
            W: { export: 'Export', exportHtml: 'Save HTML', exportPdf: 'Save PDF', copyTables: 'Copy tables' } })
        : h(ExportMenu, { c, enabled, copied: false, saved: false, copyCSV: run,
            labels: { export: 'Export', copied: 'Copied', saved: 'Saved', copyCsv: 'Copy CSV', saveCsv: 'Save CSV' } }));
    const { rerender } = render(menu(false, true));
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    for (const ready of [true, false, true]) {
        rerender(menu(true, ready));
        expect(button.disabled).toBe(true);
        expect(button.style.opacity).toBe('0.5');
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    rerender(menu(false, false));
    expect(button.disabled).toBe(true);
    rerender(menu(false, true));
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: kind === 'report' ? 'Save HTML' : 'Copy CSV' }));
    expect(run).toHaveBeenCalledTimes(1);
});

it('blocks copying retained rows after optimization until the final answer arrives', () => {
    const c = getPalette();
    const results = (isOptimizing: boolean, pending: boolean) => h(DesignContext.Provider, {
        value: { isOptimizing } as ContextType<typeof DesignContext>,
    }, h(ResultsSection, {
        c, label: 'Results', open: true, setOpen: vi.fn(), count: 1, pending,
        actions: h(ExportMenu, { c, enabled: true, copied: false, saved: false,
            labels: { export: 'Export', copied: 'Copied', saved: 'Saved', copyCsv: 'Copy CSV' } }),
    }, h(ResultsGrid<{ x: number }>, { c, columns: [{ key: 'x', label: 'X' }], rows: [{ x: 1 }] })));
    const { rerender } = render(results(false, false));
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Export' });
    const body = screen.getByRole('table').querySelector('tbody')!;
    const opacity = button.style.opacity;
    fireEvent.click(button);
    rerender(results(false, true));
    expect(button.disabled).toBe(true);
    expect(button.style.opacity).toBe(opacity);
    expect(screen.queryByText('Copy CSV')).toBeNull();
    expect(body.hasAttribute('inert')).toBe(true);
    rerender(results(true, false));
    expect(body.hasAttribute('inert')).toBe(true);
    rerender(results(false, false));
    expect(button.disabled).toBe(false);
    expect(body.hasAttribute('inert')).toBe(false);
});

it.each([
    ['up', 6, 32], ['down', 280, 216], ['up', 150, 86], ['down', 150, 176],
] as const)('places a %s menu at the reachable side of a trigger at y=%d', (drop, top, expectedTop) => {
    vi.stubGlobal('innerHeight', 310);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(58);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    const copy = vi.fn();
    const menu = h(ExportMenu, { c: { text: '#111', panel: '#fff', border: '#aaa', accent: 'blue', error: 'red' },
        drop, enabled: true, copied: false, saved: false, copyCSV: copy,
        labels: { export: 'Export', copied: 'Copied', saved: 'Saved', copyCsv: 'Copy CSV', saveCsv: 'Save CSV' } });
    const { container } = render(h('div', { style: { overflow: 'hidden', height: 22 } }, menu));
    const trigger = screen.getByRole('button', { name: 'Export' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 65, 22));
    fireEvent.click(trigger);
    const item = screen.getByRole('button', { name: 'Copy CSV' });
    expect(container.contains(item)).toBe(false);
    expect(item.parentElement?.style.top).toBe(expectedTop + 'px');
    expect(document.activeElement).toBe(item);
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    expect(copy).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Copy CSV' }));
    expect(copy).toHaveBeenCalledOnce();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

function clipboard(writeText?: (text: string) => Promise<void>) {
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: writeText ? { writeText } : undefined } }));
}

it.each(['desktop', 'web'])('copies detached CSV results using the %s clipboard', async platform => {
    const main = vi.fn(), child = vi.fn(), native = vi.fn();
    const frame = document.body.appendChild(document.createElement('iframe'));
    try {
        clipboard(main);
        Object.defineProperty(frame.contentWindow!.navigator, 'clipboard', { value: { writeText: child } });
        if (platform === 'desktop') vi.stubGlobal('electronAPI', { clipboard: { writeText: native } });
        const source = { current: frame.contentDocument!.body };
        const { result } = renderHook(() => useCsvExport(() => 'Peaks', () => '', source));
        await act(() => result.current.copyCSV());
        expect(platform === 'desktop' ? native : child).toHaveBeenCalledWith('Peaks');
        expect(platform === 'desktop' ? child : native).not.toHaveBeenCalled();
        expect(main).not.toHaveBeenCalled();
    } finally {
        frame.remove();
    }
});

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

it('never requests browser permission if the desktop clipboard is missing', async () => {
    const browser = vi.fn();
    clipboard(browser);
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const { result } = renderHook(() => useCsvExport(() => 'x,y\n1,2', () => 'file.csv'));
    await act(() => result.current.copyCSV());
    expect(browser).not.toHaveBeenCalled();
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
