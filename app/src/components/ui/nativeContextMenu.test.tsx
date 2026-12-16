import { cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNativeContextMenu } from './nativeContextMenu.js';

afterEach(cleanup);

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
