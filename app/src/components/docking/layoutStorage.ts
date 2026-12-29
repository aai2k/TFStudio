/**
 * Saving and restoring the window layout: the docked tree, the tools torn off
 * into windows of their own, and the screen rectangle each of those occupied.
 */

import {
  makeGroup, addTab, cleanup, findFirstGroup, newTabId, rekeyTree, removeTab, tabsIn,
} from './treeUtils.js';
import { toolMinimum } from './paneSize.js';
import { TOOL_CONFIGS } from './windowRegistry.js';
import type { DockNode, DockTab } from './treeUtils.js';

export type WindowBounds = { left: number; top: number; width: number; height: number };
type AvailableScreen = Partial<{ availLeft: number; availTop: number; availWidth: number; availHeight: number }>;
type SavedFloat = { id?: string; toolId: string; title?: string; bounds?: Partial<WindowBounds> | null };
type SavedLayout = { type?: undefined; session?: string; tree?: DockNode | null; floats?: SavedFloat[] | null };
type NativeHost = Window & { electronAPI?: { nativeWindows?: boolean } };
export type DockFloat = DockTab & { bounds: WindowBounds; popupId?: string };

const LAYOUT_STORAGE_KEY = 'tfstudio-saved-layout';
// A tab id is unique for the lifetime of the app. A later launch can reuse the same id.
const layoutSession = Math.random().toString(36).slice(2);
type Position = { tab: Pick<SavedFloat, 'toolId' | 'id'>; floating: boolean };

function positions(docked: readonly DockTab[], floating: readonly SavedFloat[]): Position[] {
    return [...docked.map(tab => ({ tab, floating: false })), ...floating.map(tab => ({ tab, floating: true }))];
}

function matchOpenCopies(slots: Position[], open: Position[], sameSession: boolean) {
    const matched = new Map<Position['tab'], string>();
    const take = (fits: (slot: Position, live: Position) => boolean) => {
        for (const slot of slots) {
            if (matched.has(slot.tab)) continue;
            const i = open.findIndex(live => live.tab.toolId === slot.tab.toolId && fits(slot, live));
            if (i >= 0) matched.set(slot.tab, open.splice(i, 1)[0]!.tab.id!);
        }
    };
    if (sameSession) take((slot, live) => slot.tab.id === live.tab.id);
    take((slot, live) => slot.floating === live.floating);
    take(() => true);
    return matched;
}

// Older layouts can still contain tools removed from the app. Closing their
// tabs also adjusts the selected index and frees space taken by empty panes.
function availableTree(tree: DockNode | null | undefined) {
    const retired = tabsIn(tree).filter(tab => !Object.hasOwn(TOOL_CONFIGS, tab.toolId));
    if (!retired.length) return tree;
    for (const tab of retired) [tree] = removeTab(tree, tab.id);
    return cleanup(tree);
}

/** Restore the saved rectangles and preserve the jobs and controls of surviving copies. */
function restoreLayoutCopies(saved: SavedLayout, docked: readonly DockTab[], floating: readonly DockFloat[]) {
    const available = availableTree(saved.tree);
    const tornOff = (saved.floats || []).filter(f => Object.hasOwn(TOOL_CONFIGS, f.toolId));
    const matched = matchOpenCopies(positions(tabsIn(available), tornOff), positions(docked, floating), saved.session === layoutSession);
    const tree = rekeyTree(available, tab => matched.get(tab) ?? newTabId()) ?? null;
    const floats = tornOff.map(f => {
        const popupId = newTabId();
        const id = matched.get(f);
        return {
            id: id ?? popupId,
            ...(id ? { popupId } : {}),
            toolId: f.toolId,
            title: f.title || TOOL_CONFIGS[f.toolId]?.title || f.toolId,
            bounds: clampToScreen(f.bounds, typeof screen !== 'undefined' ? screen : null, f.toolId),
        };
    });
    return { tree, floats };
}

// Whether a tool can be given a top-level OS window of its own. The desktop
// bridge says so outright; hosts that stand in for it, such as the browser
// demo, have only a popup to offer and leave the flag undefined. Asking for the
// bridge alone is not enough, since standing in for it is exactly what the
// browser demo's shim is for.
export function hasNativeWindows() {
    return typeof window !== 'undefined' && !!(window as NativeHost).electronAPI?.nativeWindows;
}

// A saved layout is the docked tree plus the tools that were torn off, with the
// screen rectangle each one occupied. Layouts saved before tear-off existed are
// a bare tree, and still load.
export function saveLayout(tree: DockNode | null | undefined, floats: readonly SavedFloat[] = []) {
    try {
        localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({
            version: 3,
            session: layoutSession,
            tree,
            floats: floats.map(f => ({ id: f.id, toolId: f.toolId, title: f.title, bounds: f.bounds })),
        }));
    } catch {}
}

// The opening rectangle and the native resize limit must both fit the screen.
export function floatMinimum(toolId: string, area: AvailableScreen) {
    const minimum = toolMinimum(toolId);
    const width = minimum.floatWidth ?? minimum.width;
    return {
        width: Math.max(320, Math.min(width, area.availWidth || width)),
        height: Math.max(240, Math.min(minimum.height, area.availHeight || minimum.height)),
    };
}

// A window restored onto a monitor that is no longer attached would be
// unreachable, so a rectangle that does not overlap the screen we can see is
// pulled back onto it. The bounds are in CSS pixels, matching what
// `window.open` takes.
export function clampToScreen(bounds: Partial<WindowBounds> | null | undefined, screenInfo: AvailableScreen | null | undefined, toolId = ''): WindowBounds {
    const s = screenInfo || {};
    const availLeft = Number.isFinite(s.availLeft) ? s.availLeft! : 0;
    const availTop = Number.isFinite(s.availTop) ? s.availTop! : 0;
    const availWidth = s.availWidth || 1280;
    const availHeight = s.availHeight || 800;

    const minimum = floatMinimum(toolId, s);
    const width = Math.max(minimum.width, Math.min(bounds?.width || 720, availWidth));
    const height = Math.max(minimum.height, Math.min(bounds?.height || 520, availHeight));
    const right = availLeft + availWidth;
    const bottom = availTop + availHeight;

    const left = Number.isFinite(bounds?.left) ? bounds!.left! : availLeft + 120;
    const top = Number.isFinite(bounds?.top) ? bounds!.top! : availTop + 120;

    // Since the size is already no bigger than the screen, pinning each edge
    // inside the available area is enough to bring back a window saved on a
    // monitor that is no longer attached, whichever side it was on.
    return {
        left: Math.max(availLeft, Math.min(left, right - width)),
        top: Math.max(availTop, Math.min(top, bottom - height)),
        width, height,
    };
}

// Whether a layout was ever saved. Startup asks before restoring: with nothing
// saved the workspace opens empty rather than on a preset.
export function hasSavedLayout() {
    try { return !!localStorage.getItem(LAYOUT_STORAGE_KEY); }
    catch { return false; }
}

export function loadSavedLayout(docked: readonly DockTab[] = [], floating: readonly DockFloat[] = []) {
    try {
        const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw) as DockNode | SavedLayout;
        const isTree = saved && (saved.type === 'tabs' || saved.type === 'split');
        const restored = restoreLayoutCopies(isTree ? { tree: saved } : saved, docked, floating);
        let { tree } = restored;
        const { floats } = restored;

        // A layout carrying torn-off tools can reach a host with no window to
        // put them in. They are docked rather than dropped, so restoring keeps
        // every tool the layout was saved with.
        if (floats.length && !hasNativeWindows()) {
            for (const f of floats) {
                const group = tree && findFirstGroup(tree);
                const tab = { id: f.id, toolId: f.toolId, title: f.title };
                tree = group ? addTab(tree, group.id, tab) : makeGroup([tab]);
            }
            return { tree, floats: [] };
        }
        return { tree, floats };
    } catch { return null; }
}
