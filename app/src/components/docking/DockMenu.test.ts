import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { createElement as h, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../constants/locales/en.js';
import { getPalette } from '../../constants/colorPalettes.js';
import { FloatWindows } from './FloatWindows.js';
import { makeGroup, makeSplit, tabsIn, type DockNode } from './treeUtils.js';
import { useDockTree } from './useDockTree.js';
import { useFloatWindows } from './useFloatWindows.js';

vi.mock('./ToolContent.js', () => ({ FloatToolHost: () => null }));
vi.mock('./windowRegistry.js', () => ({ helpAnchorFor: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const editor = { id: 'editor', toolId: 'design-editor', title: 'Editor' };
const plot = { id: 'plot', toolId: 'optical-eval', title: 'Evaluation' };
const tool = { id: 'floating-copy', toolId: 'gd-gdd', title: 'GD' };
const group = makeGroup([editor]);
const other = makeGroup([plot]);
const layout = makeSplit('h', [group, other]);

function detached(initial: DockNode | null, platform = 'linux') {
    vi.stubGlobal('electronAPI', { platform, nativeWindowDrag: platform === 'linux' });
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const startWindowDrag = vi.fn(), onPreview = vi.fn();
    const win = Object.assign(frame.contentWindow!, { close: () => frame.remove(), electronAPI: { startWindowDrag } });
    vi.spyOn(window, 'open').mockReturnValue(win);
    const lastGroupRef = { current: 'removed' };
    let current = initial;
    function Layout() {
        const [tree, setTree] = useState(initial);
        current = tree;
        const { placeTab } = useDockTree();
        const { tearOff, floats, floatWinsRef, dockFloat } = useFloatWindows({
            setTree, placeTab, lastGroupRef, setDragActive: vi.fn(), setForcedZone: vi.fn(),
        });
        return h('div', null,
            h('button', { onClick: () => tearOff(tool, { x: 350, y: 30 }) }, 'Detach'),
            h(FloatWindows, {
                tree, lastGroupRef, onPreview, floats, floatWinsRef, onDock: dockFloat, onClose: vi.fn(),
                c: getPalette('Light'), t: en, locale: 'en', theme: 'Light', ribbonStyle: 'classic',
                missingMaterialIds: [], onDragOver: vi.fn(), onDrop: vi.fn(),
            }));
    }
    const view = render(h(Layout));
    fireEvent.click(view.getByText('Detach'));
    const ui = within(win.document.body);
    return { ui, win, startWindowDrag, lastGroupRef, onPreview, tree: () => current };
}

const labels = en.docking.placement;

it.each([
    ['left', 'h', 0], ['right', 'h', 1], ['top', 'v', 0], ['bottom', 'v', 1],
] as const)('places the detached copy on the %s edge of the selected pane', (zone, direction, side) => {
    const { ui, tree, startWindowDrag, onPreview } = detached(layout);
    const arrow = ui.getByTitle(labels.choose);
    fireEvent.mouseDown(arrow);
    fireEvent.click(arrow);
    const map = within(ui.getByRole('group', { name: labels.pane }));
    expect(map.getByTitle(en.windowTitles['design-editor'])).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(map.getByTitle(en.windowTitles['optical-eval']));
    const row = ui.getByTitle(labels[zone]);
    fireEvent.mouseEnter(row);
    expect(onPreview).toHaveBeenLastCalledWith({ groupId: other.id, zone });
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    const split = tree()?.children?.[1];
    expect(split).toMatchObject({ type: 'split', direction });
    expect(tabsIn(split?.children?.[side])).toEqual([tool]);
    expect(tabsIn(tree()?.children?.[0])).toEqual([editor]);
    expect(startWindowDrag).not.toHaveBeenCalled();
    expect(ui.queryByTitle(labels.choose)).toBeNull();
});

it('reads the last focused pane when opening and joins it as a tab', () => {
    const { ui, tree, lastGroupRef } = detached(layout);
    lastGroupRef.current = other.id;
    fireEvent.click(ui.getByTitle(labels.choose));
    expect(ui.getByTitle(en.windowTitles['optical-eval'])).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(ui.getByTitle(labels.center));
    expect(tree()?.children?.[1]).toMatchObject({ tabs: [plot, tool], activeTab: 1 });
});

it('keeps one-click docking when the main window is empty', () => {
    const { ui, tree } = detached(null);
    expect(ui.queryByTitle(labels.choose)).toBeNull();
    fireEvent.click(ui.getByTitle(en.docking.dock));
    expect(tabsIn(tree())).toEqual([tool]);
});

it('navigates and dismisses in the detached document without starting a drag', () => {
    const { ui, win, tree, onPreview } = detached(group);
    const arrow = ui.getByTitle(labels.choose);
    fireEvent.click(arrow);
    expect(ui.queryByRole('group', { name: labels.pane })).toBeNull();
    fireEvent.keyDown(ui.getByTitle(labels.center), { key: 'ArrowLeft' });
    expect(win.document.activeElement).toBe(ui.getByTitle(labels.left));
    expect(onPreview).toHaveBeenLastCalledWith({ groupId: group.id, zone: 'left' });
    fireEvent.keyDown(ui.getByTitle(labels.left), { key: 'ArrowRight' });
    expect(win.document.activeElement).toBe(ui.getByTitle(labels.center));
    fireEvent.keyDown(win.document, { key: 'Escape' });
    expect(win.document.activeElement).toBe(arrow);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(ui.queryByTitle(labels.left)).toBeNull();
    for (const outside of [win.document.body, document.body]) {
        fireEvent.click(arrow);
        fireEvent.mouseDown(outside);
        expect(ui.queryByTitle(labels.left)).toBeNull();
    }
    expect(tree()).toEqual(group);
});

it('keeps the pane map when removing a tool left a split around a nested layout', () => {
    const { ui, tree, win, onPreview } = detached(makeSplit('v', [layout]));
    fireEvent.click(ui.getByTitle(labels.choose));
    expect(ui.getByRole('group', { name: labels.pane })).toBeVisible();
    fireEvent.blur(win);
    expect(ui.queryByTitle(labels.center)).toBeNull();
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(tabsIn(tree())).toEqual([editor, plot]);
});

it.each(['linux', 'win32', 'darwin'])('keeps the same five labelled icons and direct Dock action on %s', platform => {
    const { ui, tree } = detached(group, platform);
    const arrow = ui.getByTitle(labels.choose);
    fireEvent.click(arrow);
    const dialog = ui.getByRole('dialog');
    expect(within(dialog).getAllByRole('button')).toHaveLength(5);
    expect(dialog.textContent).toBe('');
    fireEvent.click(arrow);
    fireEvent.click(ui.getByTitle(en.docking.dock));
    expect(tabsIn(tree())).toEqual([editor, tool]);
});
