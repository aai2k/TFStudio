import { cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNativeContextMenu } from './nativeContextMenu.js';

afterEach(cleanup);

it('allows drags into results or editors to select text only if they started on selectable text', () => {
    const { container } = render(<iframe/>);
    const child = container.querySelector('iframe')!.contentDocument!;
    for (const doc of [document, child]) {
        const { unmount } = renderHook(() => useNativeContextMenu(doc));
        const panel = doc.body.appendChild(doc.createElement('div'));
        panel.innerHTML = '<div style="user-select:none">Explorer</div><span style="user-select:text">Result</span><input>';
        const heading = panel.firstElementChild!;
        const result = panel.querySelector('span')!;
        const input = panel.querySelector('input')!;
        const select = (target: Element) => fireEvent(target, new Event('selectstart', { bubbles: true, cancelable: true }));
        fireEvent.pointerDown(heading);
        expect(select(result)).toBe(false);
        expect(select(input)).toBe(false);
        fireEvent.pointerUp(result);
        expect(select(input)).toBe(true);
        fireEvent.pointerDown(result);
        expect(select(result)).toBe(true);
        fireEvent.pointerUp(heading);
        fireEvent.pointerDown(heading);
        fireEvent.pointerCancel(heading);
        expect(select(input)).toBe(true);
        unmount();
        fireEvent.pointerDown(heading);
        expect(select(result)).toBe(true);
        panel.remove();
    }
});

it('keeps Select All inside fields and lets the grid handle it before the document', () => {
    const { container } = render(<iframe/>);
    const child = container.querySelector('iframe')!.contentDocument!;
    const chord = { key: 'a', ctrlKey: true };
    for (const doc of [document, child]) {
        const { unmount } = renderHook(() => useNativeContextMenu(doc));
        const panel = doc.body.appendChild(doc.createElement('div'));
        panel.innerHTML = '<button>Tab</button><input type="checkbox"><input type="number"><textarea></textarea><div tabindex="0">Grid</div>';
        expect(fireEvent.keyDown(doc.body, chord)).toBe(false);
        expect(fireEvent.keyDown(panel.firstElementChild!, { code: 'KeyA', key: 'ф', ctrlKey: true })).toBe(false);
        expect(fireEvent.keyDown(panel.querySelector('[type=checkbox]')!, chord)).toBe(false);
        for (const field of panel.querySelectorAll('[type=number], textarea')) expect(fireEvent.keyDown(field, chord)).toBe(true);
        const grid = panel.lastElementChild!;
        const select = vi.fn((event: Event) => event.preventDefault());
        grid.addEventListener('keydown', select);
        fireEvent.keyDown(grid, chord);
        expect(select).toHaveBeenCalledOnce();
        expect(fireEvent.keyDown(panel, { key: 'c', ctrlKey: true })).toBe(true);
        unmount();
        panel.remove();
        expect(fireEvent.keyDown(doc.body, chord)).toBe(true);
    }
});

it('suppresses browser commands on controls and empty space and leaves custom menus alone', () => {
    const custom = vi.fn();
    const { container } = render(<div onContextMenu={custom}><button><img/></button><input type="checkbox"/></div>);
    const { unmount } = renderHook(() => useNativeContextMenu(document));
    for (const target of container.querySelectorAll('*')) expect(fireEvent.contextMenu(target)).toBe(false);
    expect(custom).toHaveBeenCalledTimes(4);
    expect(fireEvent.contextMenu(document.body)).toBe(false);
    unmount();
    expect(fireEvent.contextMenu(document.body)).toBe(true);
});

it('keeps native text and image commands in a detached window including Shift+right-click on a plot', () => {
    const { container } = render(<iframe/>);
    const doc = container.querySelector('iframe')!.contentDocument!;
    const { unmount } = renderHook(() => useNativeContextMenu(doc));
    doc.body.innerHTML = '<button></button><input><input type="number"><textarea></textarea><canvas></canvas><img><span>result</span>';
    expect(fireEvent.contextMenu(doc.querySelector('button')!)).toBe(false);
    for (const target of doc.querySelectorAll('input, textarea, canvas, img')) {
        expect(fireEvent.contextMenu(target)).toBe(true);
    }
    const plot = doc.querySelector('canvas')!;
    plot.oncontextmenu = event => { if (!event.shiftKey) event.preventDefault(); };
    expect(fireEvent.contextMenu(plot)).toBe(false);
    expect(fireEvent.contextMenu(plot, { shiftKey: true })).toBe(true);
    const text = doc.querySelector('span')!;
    doc.getSelection()!.selectAllChildren(text);
    expect(fireEvent.contextMenu(text)).toBe(true);
    unmount();
    expect(fireEvent.contextMenu(doc.body)).toBe(true);
});
