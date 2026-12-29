import { afterEach, expect, it, vi } from 'vitest';
import { loadSavedLayout, saveLayout } from './layoutStorage.js';
import { makeGroup, makeSplit, newTabId, tabsIn } from './treeUtils.js';

const tool = { title: 'Monte Carlo', toolId: 'error-analysis' };
const bounds = { width: 900, height: 600, left: 140, top: 100 };
const tab = () => ({ ...tool, id: newTabId() });
const float = () => ({ ...tab(), bounds });
const storageKey = 'tfstudio-saved-layout';

afterEach(() => {
    localStorage.removeItem(storageKey);
    vi.unstubAllGlobals();
});

it.each([
    ['optical-eval', 420, 340],
    ['design-editor', 492, 320],
] as const)('keeps the detached %s minimum when restoring a narrow pane', (toolId, width, height) => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    vi.stubGlobal('screen', { availWidth: 1200, availHeight: 800, availLeft: -1200, availTop: 10 });
    saveLayout(null, [{ toolId, bounds: { left: -320, top: 570, width: 320, height: 240 } }]);
    expect(loadSavedLayout()!.floats[0]!.bounds).toEqual({ left: -width, top: 810 - height, width, height });
});

it('skips retired tools in docked and floating layouts without losing the selected tab', () => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const retired = () => ({ id: newTabId(), toolId: 'optimizer-benchmark', title: 'Optimizer Benchmark' });
    const selected = tab(), other = tab(), running = float();
    const tree = makeSplit('h', [makeGroup([retired()]), makeGroup([retired(), selected, other], 1)]);
    saveLayout(tree, [{ ...retired(), bounds }, running]);

    const restored = loadSavedLayout([selected, other], [running])!;
    expect(restored.tree).toMatchObject({
        type: 'split', sizes: [100], children: [{ tabs: [selected, other], activeTab: 0 }],
    });
    expect(restored.floats.map(t => t.id)).toEqual([running.id]);
});

it('restores a running float even when a docked duplicate opened after the layout was saved', () => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const running = float();
    saveLayout(null, [running]);
    const next = loadSavedLayout([tab()], [running])!;
    expect(next.tree).toBeNull();
    expect(next.floats).toEqual([{ ...running, popupId: expect.any(String) }]);
    expect(next.floats[0]!.popupId).not.toBe(running.id);
});

it('reserves saved identities before filling empty slots and moving copies across placements', () => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const closed = tab(), moved = float(), retained = float(), extra = tab();
    saveLayout(makeGroup([closed]), [moved, retained]);
    const next = loadSavedLayout([moved, extra], [retained])!;
    expect(tabsIn(next.tree).map(t => t.id)).toEqual([extra.id]);
    expect(next.floats.map(t => t.id)).toEqual([moved.id, retained.id]);
    expect(new Set(next.floats.map(t => t.popupId)).size).toBe(2);
});

it('prefers open floats for older layouts and ignores reused IDs from other sessions', () => {
    vi.stubGlobal('electronAPI', { nativeWindows: true });
    const running = float(), docked = tab();
    for (const saved of [
        { version: 2, tree: null, floats: [{ ...tool, bounds }] },
        { version: 3, session: 'previous-launch', floats: [{ ...docked, bounds }] },
    ]) {
        localStorage.setItem(storageKey, JSON.stringify(saved));
        expect(loadSavedLayout([docked], [running])!.floats[0]!.id).toBe(running.id);
    }
});

it('docks the same copy on a host without native windows and rekeys a bare legacy tree', () => {
    vi.stubGlobal('electronAPI', { nativeWindows: false });
    const running = float();
    saveLayout(null, [running]);
    const restored = loadSavedLayout([running, tab()])!;
    expect(restored.floats).toEqual([]);
    expect(tabsIn(restored.tree).map(t => t.id)).toEqual([running.id]);

    localStorage.setItem(storageKey, JSON.stringify(makeGroup([running])));
    expect(tabsIn(loadSavedLayout()!.tree)[0]!.id).not.toBe(running.id);
});
