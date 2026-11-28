/** Which ribbon commands are available in the current host. */

import { WINDOW_REGISTRY } from './docking/windowRegistry.js';

// Buttons that run a command of the shell itself (hooks/useAppCommands.js).
const SHELL_COMMANDS = new Set([
    'new-design', 'open-project', 'import-designs', 'save', 'save-as', 'undo', 'redo', 'preferences',
    'filter-design', 'stack-formula', 'edge-filter', 'bbm-simulator', 'mono-simulator', 'interactive',
]);

// Buttons that carry an action the shell answers (components/Toolbar.js, hooks/useAppCommands.js).
const MENU_ACTIONS = new Set(['welcome', 'tutorials', 'about']);
const DESKTOP_ANALYSES = new Set(['edge-filter', 'bbm-simulator', 'mono-simulator']);
type Host = Window & { electronAPI?: { nativeWindows?: boolean; openHelp?: unknown; checkForUpdates?: unknown } };

/** Whether the ribbon button `id`, carrying `action` when it has one, has anything to run. */
export function isToolAvailable(id: string, action?: string | null) {
    const host = typeof window === 'undefined' ? undefined : (window as Host).electronAPI;
    if (id === 'help-docs' && !action) return typeof host?.openHelp === 'function';
    if (id === 'check-updates' && action === id) return typeof host?.checkForUpdates === 'function';
    if (action) return MENU_ACTIONS.has(action);
    if (DESKTOP_ANALYSES.has(id) && host?.nativeWindows === false) return false;
    return SHELL_COMMANDS.has(id) || !!WINDOW_REGISTRY[id]?.component;
}
