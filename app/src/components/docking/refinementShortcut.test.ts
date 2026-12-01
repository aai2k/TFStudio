import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { DesignProvider, makeDefaultDesign } from '../../state/DesignContext.js';
import * as solver from '../../utils/refinement/runRefinement.js';
import { DockingLayout } from './DockingLayout.js';
import { saveLayout } from './layoutStorage.js';
import { makeGroup, makeSplit, newTabId, type DockNode } from './treeUtils.js';

const copy = () => ({ id: newTabId(), toolId: 'refinement', title: en.windowTitles.refinement });
const f5 = (target: HTMLElement | Window) => fireEvent.keyDown(target, { key: 'F5' });
const cycles = (root: HTMLElement) => within(root).getByRole('combobox', { name: /^Cycles/ });

function openRefinements(tree: DockNode, floats: ReturnType<typeof copy>[] = []) {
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
        h(DockingLayout, { c: getPalette('Light'), t: en, locale: 'en', theme: 'Light', layoutRequest: { type: 'restore', ts: 1 } })));
    return { view, run };
}

afterEach(async () => {
    await act(async () => cleanup());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
});

it('runs and stops only the focused Refinement when two dock groups show it', async () => {
    const editor = { id: newTabId(), toolId: 'design-editor', title: en.windowTitles['design-editor'] };
    const { view, run } = openRefinements(makeSplit('h', [makeGroup([copy(), editor]), makeGroup([copy()])]));
    const [left, right] = view.container.querySelectorAll<HTMLElement>('[data-dockgroup-root]');
    expect(f5(window)).toBe(false);
    expect(run).not.toHaveBeenCalled();
    const limit = cycles(right!);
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

    fireEvent.click(within(left!).getByText(editor.title));
    f5(window);
    expect(run.mock.calls.map(call => call[2].maxIter)).toEqual([5, 5]);
});

it('uses the floating window for F5 and commits the cycle field in its document', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const win = frame.contentWindow!;
    vi.spyOn(window, 'open').mockReturnValue(win);
    vi.spyOn(win, 'close').mockImplementation(() => {});
    try {
        const { run } = openRefinements(makeGroup([copy()]), [copy()]);
        const child = win.document.body;
        fireEvent.change(cycles(child), { target: { value: 'custom' } });
        const input = within(child).getByLabelText(en.refinement.cycles, { selector: 'input' });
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
