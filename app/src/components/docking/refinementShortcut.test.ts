import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { DesignProvider, makeDefaultDesign } from '../../state/DesignContext.js';
import * as solver from '../../utils/refinement/runRefinement.js';
import { WindowVisibilityProvider } from '../windows/windowVisibility.js';
import { DockingLayout } from './DockingLayout.js';
import { saveLayout } from './layoutStorage.js';
import { makeGroup, makeSplit, newTabId, type DockNode } from './treeUtils.js';

const copy = () => ({ id: newTabId(), toolId: 'refinement', title: en.windowTitles.refinement });
const editor = () => ({ id: newTabId(), toolId: 'design-editor', title: en.windowTitles['design-editor'] });
const f5 = (target: HTMLElement | Window) => fireEvent.keyDown(target, { key: 'F5' });
const limitIn = (root: HTMLElement) => within(root).getByRole('combobox', { name: en.refinement.maxIterations });

function openRefinements(tree: DockNode, floats: ReturnType<typeof copy>[] = [], mainVisible = true) {
    vi.stubGlobal('electronAPI', { nativeWindows: true, analysisEvaluate: async () => null });
    saveLayout(tree, floats);
    const design = { ...makeDefaultDesign(), meritOperands: [{ id: 'min', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
    const state = { activeDesignId: design.id, designs: { [design.id]: design } };
    const run = vi.spyOn(solver, 'runRefinement').mockImplementation((_design, _rows, _settings, hooks) => {
        hooks?.onStart?.({ seed: null });
        return new Promise(resolve => hooks!.signal!.addEventListener('abort', () => resolve({
            completed: false, stopReason: 'stopped', iter: 0, mf: null, omf: null, mfInitial: null,
            omfInitial: null, frontLayers: null, backLayers: null, seed: null,
        }), { once: true }));
    });
    const view = render(h(DesignProvider, { ...state, getDesignState: () => state, onDesignChange: vi.fn() },
        h(WindowVisibilityProvider, { visible: mainVisible },
            h(DockingLayout, { c: getPalette('Light'), t: en, locale: 'en', theme: 'Light', layoutRequest: { type: 'restore', ts: 1 } }))));
    return { view, run };
}

function floatFrame() {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const win = frame.contentWindow!;
    vi.spyOn(window, 'open').mockReturnValue(win);
    vi.spyOn(win, 'close').mockImplementation(() => {});
    return { frame, win };
}

afterEach(async () => {
    await act(async () => cleanup());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
});

it('runs and stops only the focused Refinement when two dock groups show it', async () => {
    const designTab = editor();
    const { view, run } = openRefinements(makeSplit('h', [makeGroup([copy(), designTab]), makeGroup([copy()])]));
    const [left, right] = view.container.querySelectorAll<HTMLElement>('[data-dockgroup-root]');
    const limit = limitIn(right!);
    fireEvent.change(limit, { target: { value: '5' } });
    limit.focus();
    f5(limit);
    expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5]);
    const signal = run.mock.calls[0]![3]!.signal!;

    fireEvent.click(within(left!).getByText(en.windowTitles.refinement));
    f5(window);
    expect(signal.aborted).toBe(false);
    expect(run).toHaveBeenCalledOnce();

    fireEvent.click(within(right!).getByText(en.windowTitles.refinement));
    await act(async () => { f5(window); });
    expect(signal.aborted).toBe(true);
    expect(run).toHaveBeenCalledOnce();

    fireEvent.click(within(left!).getByText(designTab.title));
    f5(window);
    expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5, 5]);
});

it('opens and runs Refinement with no existing copy and ignores key repeats', async () => {
    const { view, run } = openRefinements(makeGroup([editor()]));
    expect(fireEvent.keyDown(window, { key: 'F5', shiftKey: true })).toBe(true);
    expect(run).not.toHaveBeenCalled();
    await act(async () => {
        expect(f5(window)).toBe(false);
        expect(f5(window)).toBe(false);
        expect(fireEvent.keyDown(window, { key: 'F5', repeat: true })).toBe(false);
    });
    expect(within(view.container).getByRole('button', { name: en.refinement.stop })).toBeTruthy();
    expect(run).toHaveBeenCalledOnce();
    expect(fireEvent.keyDown(window, { key: 'F5', repeat: true })).toBe(false);
    expect(run.mock.calls[0]![3]!.signal!.aborted).toBe(false);
});

it('reactivates a hidden copy and uses its settings', async () => {
    const designTab = editor();
    const { view, run } = openRefinements(makeGroup([copy(), designTab]));
    fireEvent.change(limitIn(view.container), { target: { value: '5' } });
    fireEvent.click(within(view.container).getByText(designTab.title));
    expect(within(view.container).queryByRole('combobox', { name: en.refinement.maxIterations })).toBeNull();
    await act(async () => { expect(f5(window)).toBe(false); });
    expect(within(view.container).getByRole('button', { name: en.refinement.stop })).toBeTruthy();
    expect(within(view.container).getAllByText(en.windowTitles.refinement)).toHaveLength(1);
    expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5]);
});

it('uses the first visible copy until a dock group is focused', () => {
    const { view, run } = openRefinements(makeSplit('h', [makeGroup([copy()]), makeGroup([copy()])]));
    const left = view.container.querySelector<HTMLElement>('[data-dockgroup-root]')!;
    fireEvent.change(limitIn(left), { target: { value: '5' } });
    expect(f5(window)).toBe(false);
    expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5]);
});

it('uses the floating window for F5 and commits the limit field in its document', async () => {
    const { frame, win } = floatFrame();
    try {
        const { run } = openRefinements(makeGroup([copy()]), [copy()]);
        const child = win.document.body;
        fireEvent.change(limitIn(child), { target: { value: 'custom' } });
        const input = within(child).getByLabelText(en.refinement.maxIterations, { selector: 'input' });
        input.focus();
        fireEvent.change(input, { target: { value: '17' } });
        expect(f5(input)).toBe(false);
        expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([17]);
        const signal = run.mock.calls[0]![3]!.signal!;

        f5(window);
        expect(signal.aborted).toBe(false);
        await act(async () => { f5(child); });
        expect(signal.aborted).toBe(true);
        f5(window);
        expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([17, null]);
    } finally {
        await act(async () => cleanup());
        frame.remove();
    }
});

it('runs a floating Refinement from the main window and stops it after minimization', async () => {
    const { frame, win } = floatFrame();
    const focus = vi.spyOn(win, 'focus').mockImplementation(() => {});
    const onWindowState = vi.fn();
    Object.assign(win, { electronAPI: { onWindowState } });
    try {
        const { run, view } = openRefinements(makeGroup([editor()]), [copy()]);
        fireEvent.change(limitIn(win.document.body), { target: { value: '5' } });
        expect(f5(window)).toBe(false);
        expect(focus).toHaveBeenCalledOnce();
        expect(within(view.container).queryByText(en.windowTitles.refinement)).toBeNull();
        expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5]);
        act(() => onWindowState.mock.calls[0]![0]({ maximized: false, minimized: true }));
        await act(async () => { expect(f5(window)).toBe(false); });
        expect(run.mock.calls[0]![3]!.signal!.aborted).toBe(true);
    } finally {
        await act(async () => cleanup());
        frame.remove();
    }
});

it.each([true, false])('opens and runs a docked Refinement from a floating tool (main visible: %s)', async mainVisible => {
    const { frame, win } = floatFrame();
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    try {
        const { run, view } = openRefinements(makeGroup([editor()]), [editor()], mainVisible);
        await act(async () => { expect(f5(win.document.body)).toBe(false); });
        expect(focus).toHaveBeenCalledOnce();
        expect(within(view.container).getByRole('button', { name: en.refinement.stop })).toBeTruthy();
        expect(run).toHaveBeenCalledOnce();
    } finally {
        await act(async () => cleanup());
        frame.remove();
    }
});
