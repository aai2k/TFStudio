import { createContext, useContext, useEffect, useEffectEvent } from 'react';
import { useWindowCopy } from '../windows/windowSession.js';
import { useWindowVisible } from '../windows/windowVisibility.js';
import type { DockNode } from './treeUtils.js';

type ShortcutHost = { view: Window; targetFor?: (toolId: string) => string | undefined };
export const WindowShortcutHost = createContext<ShortcutHost | null>(null);

/** A lone visible copy owns the shortcut across groups. With two or more, the focused group chooses. */
export function dockedShortcutTarget(tree: DockNode | null, focusedGroup: string | null, toolId: string) {
    function visibleCopies(node: DockNode): { group: string; copy: string }[] {
        if (node.type === 'split') return node.children.flatMap(visibleCopies);
        const tab = node.tabs[node.activeTab] ?? node.tabs[0];
        return tab?.toolId === toolId ? [{ group: node.id, copy: tab.id }] : [];
    }
    const copies = tree ? visibleCopies(tree) : [];
    return (copies.length === 1 ? copies[0] : copies.find(tab => tab.group === focusedGroup))?.copy;
}

export function useWindowShortcut(toolId: string, key: string, handle: (doc: Document) => void) {
    const host = useContext(WindowShortcutHost);
    const copy = useWindowCopy();
    const visible = useWindowVisible();
    const view = host?.view ?? globalThis.window;
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== key || event.defaultPrevented) return;
        if (host?.targetFor) {
            const target = host.targetFor(toolId);
            // Until a group is focused, F5 should leave both runs and the browser page in place.
            if (target === undefined) {
                event.preventDefault();
                return;
            }
            if (target !== copy) return;
        }
        event.preventDefault();
        handle(view.document);
    });
    useEffect(() => {
        if (!visible) return;
        view.addEventListener('keydown', onKey);
        return () => view.removeEventListener('keydown', onKey);
    }, [view, visible]);
}
