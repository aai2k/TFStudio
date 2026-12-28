import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { useWindowCopy } from '../windows/windowSession.js';
import { useWindowVisible } from '../windows/windowVisibility.js';
import type { DockNode } from './treeUtils.js';

type RunActions = Map<string | number, (doc?: Document) => void>;
type ShortcutHost = { view: Window; actions: RunActions; dispatch: (view: Window) => void };
export const WindowShortcutHost = createContext<ShortcutHost | null>(null);

/** Use the focused visible Refinement, or the first visible copy in the layout. */
function dockedRefinement(tree: DockNode | null, focusedGroup: string | null) {
    function visibleCopies(node: DockNode): { group: string; copy: string }[] {
        if (node.type === 'split') return node.children.flatMap(visibleCopies);
        const tab = node.tabs[node.activeTab] ?? node.tabs[0];
        return tab?.toolId === 'refinement' ? [{ group: node.id, copy: tab.id }] : [];
    }
    const copies = tree ? visibleCopies(tree) : [];
    return (copies.find(tab => tab.group === focusedGroup) ?? copies[0])?.copy;
}

function watchF5(view: Window, dispatch: (view: Window) => void) {
    const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'F5' || event.defaultPrevented) return;
        if ([event.ctrlKey, event.altKey, event.metaKey, event.shiftKey].some(Boolean)) return;
        event.preventDefault();
        if (!event.repeat) dispatch(view);
    };
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
}

export function useRefinementF5(view: Window | null, dispatch: ShortcutHost['dispatch'] | undefined) {
    const onF5 = useEffectEvent((source: Window) => dispatch?.(source));
    useEffect(() => {
        if (view) return watchF5(view, onF5);
    }, [view]);
}

type Workspace = {
    tree: DockNode | null;
    focusedGroup: { current: string | null };
    openRefinement: () => void;
    floats: readonly { toolId: string; id: string }[];
    floatWindows: Map<string, Window>;
};

function shortcutTarget(source: Window, main: Window, docked: string | undefined, { floats, floatWindows }: Pick<Workspace, 'floats' | 'floatWindows'>) {
    const floating = floats.filter(tab => tab.toolId === 'refinement' && floatWindows.has(tab.id));
    const atSource = floating.find(tab => floatWindows.get(tab.id) === source);
    const target = atSource ?? (docked === undefined ? floating[0] : undefined);
    return { copy: target?.id ?? docked, view: target ? floatWindows.get(target.id)! : main };
}

function focusShortcutTarget(source: Window, target: ReturnType<typeof shortcutTarget>) {
    if (target.view !== source || target.copy === undefined) {
        (source.document.activeElement as HTMLElement | null)?.blur?.();
    }
    if (target.view !== source) target.view.focus();
}

/** Share one Run/Stop action dispatcher across the main window and its popouts. */
export function useRefinementWorkspaceShortcut({ tree, focusedGroup, openRefinement, floats, floatWindows }: Workspace) {
    const actions = useRef<RunActions>(new Map()).current;
    const opening = useRef(false);
    const view = globalThis.window;
    const dispatch = useCallback((source: Window) => {
        if (opening.current) return;
        const docked = dockedRefinement(tree, focusedGroup.current);
        const target = shortcutTarget(source, view, docked, { floats, floatWindows });
        focusShortcutTarget(source, target);
        if (target.copy !== undefined) {
            actions.get(target.copy)?.(target.view.document);
            return;
        }
        opening.current = true;
        openRefinement();
    }, [actions, tree, focusedGroup, floats, floatWindows, view, openRefinement]);

    useRefinementF5(view, dispatch);
    useEffect(() => {
        if (!opening.current) return;
        opening.current = false;
        // Opening or selecting the tab commits the tree before the run starts.
        const copy = dockedRefinement(tree, focusedGroup.current);
        if (copy !== undefined) actions.get(copy)?.();
    }, [tree, actions, focusedGroup]);
    return useMemo(() => ({ view, actions, dispatch }), [view, actions, dispatch]);
}

export function useRefinementWindowShortcut(handle: (doc?: Document) => void) {
    const host = useContext(WindowShortcutHost);
    const actions = host?.actions;
    const copy = useWindowCopy();
    const visible = useWindowVisible();
    const view = host?.view ?? globalThis.window;
    const onF5 = useEffectEvent(handle);
    useEffect(() => {
        if (!actions || copy == null) return visible ? watchF5(view, () => onF5(view.document)) : undefined;
        const run = (doc?: Document) => onF5(doc);
        // The workspace selects active tabs and can dispatch from another
        // window before the target reports that it has been restored.
        actions.set(copy, run);
        return () => { if (actions.get(copy) === run) actions.delete(copy); };
    }, [view, visible, actions, copy]);
}
