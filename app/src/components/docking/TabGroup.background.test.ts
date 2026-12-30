import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createElement as h, useEffect, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { setWindowProgress, useReportWindowProgress, useWindowProgressTitle, type WindowProgress } from '../windows/windowProgress.js';
import { WindowCopyProvider } from '../windows/windowSession.js';
import { useWindowVisible } from '../windows/windowVisibility.js';
import { startDragPreview } from './dragPreview.js';
import { TabGroup } from './TabGroup.js';
import { useTabDrag } from './useTabDrag.js';
import { makeGroup } from './treeUtils.js';

const gd = { id: 'tab-progress-gd', toolId: 'gd-gdd', title: en.windowTitles['gd-gdd'] };
const editor = { id: 'tab-progress-editor', toolId: 'design-editor', title: en.windowTitles['design-editor'] };

beforeEach(() => { vi.useFakeTimers(); });

afterEach(() => {
    cleanup();
    setWindowProgress(gd.id, null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('skips the title indicator for quick runs and shows the latest percentage for a longer run', () => {
    const readTitle = () => useWindowProgressTitle(gd.id, gd.title, en.windowChrome);
    const { result } = renderHook(readTitle);
    const idle = { short: '', description: gd.title, nativeTitle: gd.title };

    act(() => setWindowProgress(gd.id, 'running'));
    act(() => vi.advanceTimersByTime(100));
    expect(result.current).toEqual(idle);
    act(() => setWindowProgress(gd.id, null));
    act(() => setWindowProgress(gd.id, 0));
    act(() => vi.advanceTimersByTime(149));
    act(() => setWindowProgress(gd.id, 70));
    expect(result.current).toEqual(idle);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toEqual({
        short: '70%', description: `${gd.title} · ${en.windowChrome.workingPercent(70)}`,
        nativeTitle: `70% · ${gd.title}`,
    });

    const secondTitle = renderHook(readTitle);
    expect(secondTitle.result.current).toEqual(result.current);
    act(() => setWindowProgress(gd.id, null));
    expect(result.current).toEqual(idle);
    expect(secondTitle.result.current).toEqual(idle);
});

it('keeps work and its result in an inactive tab and displays its live progress', () => {
    const disposed = vi.fn();
    let update!: (progress: WindowProgress, result?: string) => void;

    function Analysis() {
        const [progress, setProgress] = useState<WindowProgress>('running');
        const [result, setResult] = useState('Pending');
        useReportWindowProgress(progress);
        const visible = useWindowVisible();
        useEffect(() => {
            update = (next, answer) => {
                setProgress(next);
                if (answer !== undefined) setResult(answer);
            };
            return disposed;
        }, []);
        return h('output', { 'data-visible': visible }, result);
    }

    const group = makeGroup([gd, editor]);
    const props = {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false,
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: (id: string) => id === gd.toolId,
        renderContent: (tab: typeof gd) => tab.id === gd.id
            ? h(WindowCopyProvider, { copyId: tab.id }, h(Analysis)) : 'Editor content',
    };
    const draw = (activeTab: number) => h(TabGroup, { ...props, node: { ...group, activeTab } });
    const view = render(draw(0));
    const output = screen.getByText('Pending');
    expect(screen.getByTitle(gd.title)).toBeVisible();
    act(() => vi.advanceTimersByTime(150));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.working}`)).toBeVisible();
    expect(output).toHaveAttribute('data-visible', 'true');

    view.rerender(draw(1));
    expect(screen.getByText('Editor content')).toBeVisible();
    expect(disposed).not.toHaveBeenCalled();
    expect(output).toHaveAttribute('data-visible', 'false');
    expect(output).not.toBeVisible();

    act(() => update(22));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.workingPercent(22)}`)).toBeVisible();

    act(() => update(null, 'Completed result'));
    expect(screen.getByTitle(gd.title)).toBeVisible();
    view.rerender(draw(0));
    expect(screen.getByText('Completed result')).toBe(output);
    expect(output).toBeVisible();
    expect(screen.queryByText('Editor content')).toBeNull();

    view.unmount();
    expect(disposed).toHaveBeenCalledOnce();
});

it('keeps the title active while any of its calculation sources are still running', () => {
    function Sources({ main }: { main: number | null }) {
        useReportWindowProgress(main);
        useReportWindowProgress('running');
        return null;
    }

    const props = {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false, node: makeGroup([gd]),
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(), runsInBackground: () => true,
    };
    const draw = (main: number | null) => h(TabGroup, {
        ...props, renderContent: tab => h(WindowCopyProvider, { copyId: tab.id }, h(Sources, { main })),
    });
    const view = render(draw(65));
    act(() => vi.advanceTimersByTime(150));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.workingPercent(65)}`)).toBeVisible();
    view.rerender(draw(null));
    expect(screen.getByTitle(`${gd.title} · ${en.windowChrome.working}`)).toBeVisible();
});

it('prevents a tab press selecting text without skipping field blur or the drag threshold', () => {
    const onTabDragStart = vi.fn(), onBlur = vi.fn();
    const view = render(h(TabGroup, {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false, node: makeGroup([gd]),
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart,
        runsInBackground: () => false, renderContent: () => h('input', { onBlur }),
    }));
    view.container.querySelector('input')!.focus();
    const tab = screen.getByTitle(gd.title);
    expect(fireEvent.mouseDown(tab, { button: 0, clientX: 20, clientY: 10 })).toBe(false);
    expect(onBlur).toHaveBeenCalledOnce();
    fireEvent.blur(window);
    fireEvent.mouseMove(document, { buttons: 1, clientX: 80, clientY: 10 });
    expect(onTabDragStart).not.toHaveBeenCalled();
    fireEvent.mouseDown(tab, { button: 0, clientX: 20, clientY: 10 });
    expect(fireEvent.keyDown(tab, { key: 'Escape' })).toBe(false);
    fireEvent.mouseMove(document, { buttons: 1, clientX: 80, clientY: 10 });
    expect(onTabDragStart).not.toHaveBeenCalled();
    fireEvent.mouseDown(tab, { button: 0, clientX: 20, clientY: 10 });
    // The mouseup never reached this document. A later hover must not start a drag.
    fireEvent.mouseMove(document, { buttons: 0, clientX: 80, clientY: 10 });
    expect(onTabDragStart).not.toHaveBeenCalled();
    fireEvent.mouseDown(tab, { button: 0, clientX: 20, clientY: 10 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 23, clientY: 10 });
    expect(onTabDragStart).not.toHaveBeenCalled();
    fireEvent.mouseMove(document, { buttons: 1, clientX: 35, clientY: 10 });
    expect(onTabDragStart).toHaveBeenCalledOnce();
});

it('prevents text selection in All windows while allowing tab switching and closing', () => {
    const node = makeGroup([gd, editor]);
    const onTabClick = vi.fn();
    const onTabClose = vi.fn();
    const props = {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false,
        onTabClick, onTabClose, onTabDragStart: vi.fn(),
        runsInBackground: () => false, renderContent: () => null,
    };
    const view = render(h(TabGroup, { ...props, node: makeGroup([gd]) }));
    const bar = view.container.querySelector('.tabstrip-noscrollbar')!;
    Object.defineProperty(bar, 'scrollWidth', { value: 400 });
    view.rerender(h(TabGroup, { ...props, node }));
    fireEvent.click(screen.getByTitle(en.docking.allTabs));
    const menu = screen.getByRole('group', { name: en.docking.allTabs });
    expect(menu).toHaveStyle({ userSelect: 'none' });

    fireEvent.click(within(menu).getAllByTitle(en.docking.close)[0]!);
    expect(onTabClose).toHaveBeenCalledWith(gd.id);
    expect(onTabClick).not.toHaveBeenCalled();
    fireEvent.click(within(menu).getByText(editor.title));
    expect(onTabClick).toHaveBeenCalledWith(node.id, 1);
    expect(menu).not.toBeInTheDocument();
});

it('keeps progress visible in the overflow menu until the tabs fit again', () => {
    let remeasure = () => {};
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) { remeasure = callback; }
        observe() {}
        disconnect() {}
    });
    const view = render(h(TabGroup, {
        c: getPalette('Light'), t: en, locale: 'en', dragActive: false, node: makeGroup([gd]),
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: () => true, renderContent: () => null,
    }));
    const bar = view.container.querySelector('.tabstrip-noscrollbar')!;
    let stripWidth = 200;
    Object.defineProperties(bar, {
        clientWidth: { get: () => stripWidth - (screen.queryByTitle(en.docking.allTabs) ? 30 : 0) },
        scrollWidth: { value: 190 },
    });

    act(() => remeasure());
    expect(screen.queryByTitle(en.docking.allTabs)).toBeNull();
    const tab = screen.getByTitle(gd.title);
    const idleChildren = Array.from(tab.children);
    act(() => setWindowProgress(gd.id, 22));
    act(() => vi.advanceTimersByTime(150));
    act(() => remeasure());
    expect(Array.from(tab.children)).toEqual(idleChildren);
    expect(screen.getByText(gd.title).parentElement).toContainElement(screen.getByText('· 22%'));
    expect(screen.queryByTitle(en.docking.allTabs)).toBeNull();

    stripWidth = 180;
    act(() => remeasure());
    const button = screen.getByTitle(en.docking.allTabs);
    Object.defineProperty(button, 'offsetWidth', { value: 30 });
    fireEvent.click(button);
    expect(screen.getAllByText('· 22%')).toHaveLength(2);
    act(() => setWindowProgress(gd.id, null));
    act(() => remeasure());
    expect(screen.getAllByText(gd.title)).toHaveLength(2);

    stripWidth = 200;
    act(() => remeasure());
    expect(screen.queryByTitle(en.docking.allTabs)).toBeNull();
    expect(screen.getAllByText(gd.title)).toHaveLength(1);
});

function renderDragLayout(node = makeGroup([gd])) {
    const dragGhost = { show: vi.fn(), move: vi.fn(), hide: vi.fn() };
    vi.stubGlobal('electronAPI', { platform: 'win32', nativeWindows: true, dragGhost });
    const c = getPalette('Light');
    const setTree = vi.fn(), tearOff = vi.fn();
    function Layout() {
        const [dragActive, setDragActive] = useState(false);
        const [dragSrcGroupId, setDragSrcGroupId] = useState<string | null>(null);
        const drag = useTabDrag({ c, t: en, setTree, tearOff, setDragActive, setDragSrcGroupId });
        return h(TabGroup, {
            c, t: en, locale: 'en', node, dragActive, dragSrcGroupId, dropTargetRef: drag.dropTargetRef,
            onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: drag.handleTabDragStart,
            runsInBackground: () => false, renderContent: () => h('canvas'),
        });
    }
    const { container } = render(h(Layout));
    return { container, dragGhost, setTree, tearOff };
}

it('previews only the active tab’s contents and keeps the pane size for either tab', () => {
    const { container, dragGhost, tearOff } = renderDragLayout(makeGroup([gd, editor]));
    const rect = new DOMRect(10, 20, 600, 300);
    container.querySelector('[data-dockgroup-root]')!.getBoundingClientRect = () => rect;
    const start = (title: string) => {
        fireEvent.mouseDown(screen.getByTitle(title), { button: 0 });
        fireEvent.mouseMove(document, { buttons: 1, clientX: 40 });
    };
    start(gd.title);
    expect(container.querySelector('[data-dockzone="right"]')).toBeVisible();
    expect(dragGhost.show).toHaveBeenLastCalledWith(expect.objectContaining({
        title: gd.title, width: 340, height: 170, pane: { x: 10, y: 20, width: 600, height: 300 },
    }));
    fireEvent.keyDown(document, { key: 'Escape' });
    start(editor.title);
    expect(dragGhost.show).toHaveBeenLastCalledWith(expect.objectContaining({
        title: editor.title, width: 340, height: 170, pane: undefined,
    }));
    fireEvent.mouseUp(document);
    expect(tearOff).toHaveBeenCalledExactlyOnceWith(editor, expect.anything(), rect);
});

it.each(['drop', 'blur', 'Escape', 'lost release'])('blocks plot hover during a tab drag and restores the plot on %s', exit => {
    const { container, dragGhost, setTree, tearOff } = renderDragLayout();
    const plot = container.querySelector('canvas')!;
    fireEvent.mouseDown(screen.getByTitle(gd.title), { button: 0 });
    fireEvent.mouseMove(document, { buttons: 1, clientX: 40 });
    const center = container.querySelector<HTMLElement>('[data-dockzone="center"]')!;
    const overlay = center.parentElement!.parentElement!;
    expect(overlay).toHaveStyle({ position: 'absolute', pointerEvents: 'auto' });
    fireEvent.mouseMove(center, { buttons: 1 });
    expect(dragGhost.move).toHaveBeenLastCalledWith(expect.objectContaining({ overPane: true }));
    fireEvent.mouseMove(document, { buttons: 1 });
    expect(dragGhost.move).toHaveBeenLastCalledWith(expect.objectContaining({ overPane: false }));
    // The source still accepts a drop, without drawing arrows or a hover tint.
    expect(center).not.toBeVisible();
    expect(container.querySelector('[data-dockzone="right"]')).not.toBeVisible();
    fireEvent.mouseEnter(center);
    expect(plot.parentElement!.nextElementSibling).toBe(overlay);
    if (exit === 'blur') fireEvent.blur(window);
    if (exit === 'Escape') {
        const onKeyDown = vi.fn();
        plot.addEventListener('keydown', onKeyDown);
        expect(fireEvent.keyDown(plot, { key: 'Escape' })).toBe(false);
        expect(onKeyDown).not.toHaveBeenCalled();
    }
    if (exit === 'lost release') fireEvent.mouseMove(document, { buttons: 0 });
    fireEvent.mouseUp(document);
    expect(container.querySelector('[data-dockzone]')).toBeNull();
    expect(document.documentElement).not.toHaveClass('tf-tab-dragging');
    expect(dragGhost.hide).toHaveBeenCalledOnce();
    expect(container.querySelector('canvas')).toBe(plot);
    expect(setTree).toHaveBeenCalledTimes(exit === 'drop' ? 1 : 0);
    expect(tearOff).not.toHaveBeenCalled();
});

it('shows only the current active tab in the Wayland preview', async () => {
    const picture = (delay: number, data: string) => new Promise<string>(resolve =>
        setTimeout(() => resolve('data:image/png;base64,' + data), delay));
    const capture = vi.fn().mockImplementationOnce(() => picture(60, 'AQ=='))
        .mockImplementationOnce(() => picture(150, 'AA=='));
    vi.stubGlobal('electronAPI', { dragPaneImage: capture });
    const start = (isActive: boolean) => startDragPreview({
        c: getPalette('Light'), title: gd.title, isActive, clientX: 50, clientY: 40,
        sourceRect: new DOMRect(10, 20, 600, 300),
    });
    const preview = () => document.querySelector<HTMLElement>('.tf-tab-preview')!;
    start(true).end();
    const cancelled = start(true);
    vi.advanceTimersByTime(40);
    expect(preview()).not.toBeVisible();
    cancelled.end();
    const inactive = start(false);
    expect(preview()).toBeVisible();
    expect(capture).toHaveBeenCalledExactlyOnceWith({
        width: 340, height: 170, pane: { x: 10, y: 20, width: 600, height: 300 },
    });
    inactive.end();
    const active = start(true);
    active.move(new MouseEvent('mousemove', { clientX: 180, clientY: 230 }));
    await vi.advanceTimersByTimeAsync(80);
    expect(preview()).not.toBeVisible();
    await vi.advanceTimersByTimeAsync(150);
    expect(preview()).toHaveStyle({ left: '180px', top: '230px' });
    expect(preview()).toBeVisible();
    expect(preview().querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AA==');
    active.end();
    expect(preview()).toBeNull();
});

it('falls back to the Wayland title and ignores a capture taken after the frame appeared', async () => {
    const capture = new Promise<string>(resolve => setTimeout(() => resolve('data:image/png;base64,AA=='), 400));
    vi.stubGlobal('electronAPI', { dragPaneImage: () => capture });
    const drag = startDragPreview({
        c: getPalette('Light'), title: gd.title, isActive: true, clientX: 50, clientY: 40,
        sourceRect: new DOMRect(10, 20, 600, 300),
    });
    vi.advanceTimersByTime(350);
    expect(screen.getByText(gd.title)).toBeVisible();
    await vi.advanceTimersByTimeAsync(50);
    expect(document.querySelector('.tf-tab-preview')!.innerHTML).not.toContain('data:image');
    drag.end();
});

it('fades the in-page tab preview only over a docking target', () => {
    const styles = readFileSync(join(import.meta.dirname, '../../styles.css'), 'utf8');
    const { getByText } = render(h('div', null, h('style', null, styles),
        h('div', { 'data-dock-overlay': '' }, h('button', null, 'Right'))));
    const { result } = renderHook(() => useTabDrag({
        c: getPalette('Light'), t: en, tearOff: vi.fn(), setTree: vi.fn(), setDragActive: vi.fn(), setDragSrcGroupId: vi.fn(),
    }));
    result.current.handleTabDragStart(new MouseEvent('mousemove', { buttons: 1 }), gd, 'source');
    const preview = document.querySelector('.tf-tab-preview')!;
    fireEvent.mouseMove(getByText('Right'), { buttons: 1 });
    expect(getComputedStyle(preview).opacity).toBe('0.4');
    fireEvent.mouseMove(document.body, { buttons: 1 });
    expect(getComputedStyle(preview).opacity).toBe('0.9');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(preview).not.toBeInTheDocument();
});

it.each([
    { name: 'Redo', disabled: true },
    { name: 'Specification', className: 'tf-ribbon-command', title: 'Design requirements' },
])('bypasses the $name button and its tooltip only while dragging a tab', ({ name, disabled, className, title }) => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const tearOff = vi.fn();
    const { result } = renderHook(() => useTabDrag({
        c: getPalette('Light'), t: en, tearOff, setTree: vi.fn(), setDragActive: vi.fn(), setDragSrcGroupId: vi.fn(),
    }));
    const styles = readFileSync(join(import.meta.dirname, '../../styles.css'), 'utf8');
    const { container } = render(h('div', null, h('style', null, styles),
        h('button', { disabled, className, title }, h('span', null, name))));
    const label = screen.getByText(name);
    const button = label.parentElement!;
    const ribbon = container.firstElementChild!;
    result.current.handleTabDragStart(new MouseEvent('mousemove', { buttons: 1 }), gd, 'source');
    expect(getComputedStyle(button).pointerEvents).toBe('none');
    expect(getComputedStyle(label).pointerEvents).toBe('none');
    expect(getComputedStyle(ribbon).pointerEvents).toBe('auto');
    fireEvent.mouseUp(ribbon, { clientX: 120, clientY: 40 });
    expect(tearOff).toHaveBeenCalledExactlyOnceWith(gd, { x: 120, y: 40 }, undefined);
    expect(getComputedStyle(button).pointerEvents).toBe('auto');
    expect(getComputedStyle(label).pointerEvents).toBe('auto');
});

it('keeps a detached window’s last pointer event out of the next tab drag', () => {
    const node = makeGroup([gd]);
    const dropTargetRef = { current: null };
    const c = getPalette('Light');
    const draw = (dragActive: boolean, dragSrcGroupId: string | null) => h(TabGroup, {
        c, t: en, locale: 'en', node, dropTargetRef, dragActive, dragSrcGroupId,
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: () => false, renderContent: () => null,
    });
    const view = render(draw(true, null));
    const top = () => view.container.querySelector<HTMLElement>('[data-dockzone="top"]')!;
    expect(top()).toBeVisible();
    // KWin returns the pointer before the detached window's compass disappears.
    fireEvent.mouseEnter(top());
    view.rerender(draw(false, null));
    view.rerender(draw(true, 'another-group'));
    expect(top()).toBeVisible();
    expect(dropTargetRef.current).toBeNull();
    expect(top()).toHaveStyle({ backgroundColor: c.panel });

    fireEvent.mouseEnter(top());
    expect(dropTargetRef.current).toEqual({ groupId: node.id, zone: 'top' });
    expect(top()).toHaveStyle({ backgroundColor: c.accent });
    view.rerender(draw(false, null));
    view.rerender(draw(true, 'another-group'));
    expect(top()).toHaveStyle({ backgroundColor: c.panel });
});

it('shades the menu destination without intercepting the plot or showing drag targets', () => {
    const node = makeGroup([gd]);
    const draw = (groupId: string) => h(TabGroup, {
        c: getPalette('Light'), t: en, locale: 'en', node, dragActive: false,
        forcedZone: { groupId, zone: 'right' },
        onTabClick: vi.fn(), onTabClose: vi.fn(), onTabDragStart: vi.fn(),
        runsInBackground: () => false, renderContent: () => h('canvas'),
    });
    const view = render(draw(node.id));
    const plot = view.container.querySelector('canvas')!;
    const shade = plot.parentElement!.nextElementSibling;
    expect(shade).toHaveStyle({ right: '0px', width: '50%', pointerEvents: 'none' });
    expect(view.container.querySelector('[data-dockzone]')).toBeNull();
    view.rerender(draw('another-pane'));
    expect(view.container.querySelector('canvas')).toBe(plot);
    expect(shade).not.toBeInTheDocument();
});
