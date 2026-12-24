/**
 * What the menu bar, the ribbon and the keyboard can ask the app to do.
 *
 * A command that is not in one of these tables is a tool id, and opening that
 * tool is what it means.
 */

import { appShortcutFor } from '../utils/misc/appShortcuts.ts';
import { ctrlChordChar } from '../utils/misc/keyChords.ts';

import type { useDesignStore } from './useDesignStore.js';
import type { useProjectTree } from './useProjectTree.js';
import type { useAppDialogs } from './useAppDialogs.js';
import type { useWelcomeAndTutorials } from './useWelcomeAndTutorials.js';
declare const React: typeof import('react');
type Workspace = { applyPreset: (name: string) => void; saveLayout: () => void; restoreLayout: () => void; openTool: (id: string) => void };
type Host = Window & { electronAPI?: { nativeWindows?: boolean; openHelp?: (request: { anchor: string; locale: string }) => void } };
const { useCallback, useEffect, useRef } = React;

type ShortcutHandler = (event: KeyboardEvent) => void;
export const AppShortcut = React.createContext<ShortcutHandler | null>(null);

// Text fields keep native editing, but passing F3 through to the webview
// would open Find. Leave browser shortcuts alone in the web demo.
function opensBrowserFind(event: KeyboardEvent) {
    const chord = ctrlChordChar(event);
    return event.key === 'F3' || chord === 'f' || chord === 'g';
}

// Each window has its own document. Let the focused control handle keys first.
export function useAppShortcuts(doc: Document | undefined, onShortcut: ShortcutHandler | null) {
    useEffect(() => {
        if (!doc || !onShortcut) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.defaultPrevented) return;
            onShortcut(event);
            if ((window as Host).electronAPI?.nativeWindows && opensBrowserFind(event)) event.preventDefault();
        };
        doc.addEventListener('keydown', onKey);
        return () => doc.removeEventListener('keydown', onKey);
    }, [doc, onShortcut]);
}

function openDocs(locale: string) {
    (window as Host).electronAPI?.openHelp?.({ anchor: 'index', locale });
}

function toggleFullscreen(event: KeyboardEvent) {
    const doc = event.currentTarget as Document;
    return doc.fullscreenElement
        ? doc.exitFullscreen()
        : doc.documentElement.requestFullscreen();
}

/** `onInteractive` is the Interactive button (components/live/LiveDialogs.js). */
export function useAppCommands({ store, project, workspace, dialogs, welcome, locale, gamesUnlocked, onInteractive }: {
    store: ReturnType<typeof useDesignStore>; project: ReturnType<typeof useProjectTree>; workspace: Workspace;
    dialogs: ReturnType<typeof useAppDialogs>; welcome: ReturnType<typeof useWelcomeAndTutorials>;
    locale: string; gamesUnlocked: boolean; onInteractive?: () => void;
}) {
    const handleMenuAction = (action: string) => {
        const actions: Record<string, () => void> = {
            'about':         () => dialogs.setShowAbout(true),
            'welcome':       () => welcome.setShowWelcome(true),
            'tutorials':     () => welcome.setShowTutorials(true),
            'help-docs':     () => openDocs(locale),

            'layout-filter-design': () => workspace.applyPreset('filter-design'),
            'layout-full-analysis': () => workspace.applyPreset('full-analysis'),
            'layout-synthesis':     () => workspace.applyPreset('synthesis'),
            'layout-save':          () => workspace.saveLayout(),
            'layout-restore':       () => workspace.restoreLayout(),
        };
        if (actions[action]) actions[action]!();
        else if (action.startsWith('preferences:')) dialogs.setShowSettings(action.slice('preferences:'.length));
        else if (action.startsWith('tool:')) workspace.openTool(action.slice(5));
    };

    const handleToolAction = (toolId: string) => {
        const actions: Record<string, () => void> = {
            'new-design':     () => project.addItem(),
            'save':           () => project.saveDesignToDisk(),
            'save-as':        () => project.saveDesignAs(),
            'open-project':   () => project.openDesignFromFile(),
            'import-designs': () => project.importDesignsFromFiles(),
            'undo':           () => store.undo(),
            'redo':           () => store.redo(),
            'preferences':    () => dialogs.setShowSettings(true),
            'filter-design':  () => dialogs.setShowFilterDesign(true),
            'bbm-simulator':  () => dialogs.setShowBBM(true),
            'mono-simulator': () => dialogs.setShowMono(true),
            'stack-formula':  () => dialogs.setShowStackFormula(true),
            'edge-filter':    () => dialogs.setShowEdgeFilter(true),
            'help-docs':      () => openDocs(locale),
            'interactive':    () => onInteractive!(),
        };
        if (actions[toolId]) { actions[toolId]!(); return; }
        workspace.openTool(toolId);
    };

    // ── Keyboard shortcuts ────────────────────────────────────────────────────
    // Subscribed once, against a ref that is current every render: the handlers
    // below are rebuilt each render, and re-binding the listener for each of
    // them would cost a document listener swap per keystroke.
    const shortcuts = {
        'save':     () => project.saveDesignToDisk(),
        'new':      () => project.addItem(),
        'open':     () => project.openDesignFromFile(),
        'settings': () => dialogs.setShowSettings(true),
        'undo':     () => store.undo(),
        'redo':     () => store.redo(),
        'layout-filter-design': () => workspace.applyPreset('filter-design'),
        'help':       () => openDocs(locale),
        'fullscreen': toggleFullscreen,
        // Does nothing until the games have been found in About.
        'games':      () => { if (gamesUnlocked) workspace.openTool('games'); },
    };
    const shortcutsRef = useRef(shortcuts);
    shortcutsRef.current = shortcuts;

    const onShortcut = useCallback((event: KeyboardEvent) => {
        const action = appShortcutFor(event);
        if (!action) return;
        event.preventDefault();
        shortcutsRef.current[action]?.(event);
    }, []);
    useAppShortcuts(document, onShortcut);

    return { handleMenuAction, handleToolAction, onShortcut };
}
