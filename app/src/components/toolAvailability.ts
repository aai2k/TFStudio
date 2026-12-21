/** Which ribbon commands are available in the current host. */

import { useContext } from 'react';
import { DesignContext } from '../state/DesignContext.js';
import { WINDOW_REGISTRY } from './docking/windowRegistry.js';

// Buttons that run a command of the shell itself (hooks/useAppCommands.js).
const SHELL_COMMANDS = new Set([
    'new-design', 'open-project', 'save', 'save-as', 'undo', 'redo', 'preferences',
    'filter-design', 'stack-formula', 'edge-filter', 'bbm-simulator', 'mono-simulator',
]);

// Buttons that carry an action the shell answers (components/Toolbar.js, hooks/useAppCommands.js).
const MENU_ACTIONS = new Set(['welcome', 'tutorials', 'about']);
type HostApi = { openHelp?: unknown; checkForUpdates?: unknown; importDesignFiles?: unknown; setLiveBridge?: unknown };
type Host = Window & { electronAPI?: HostApi };
const HOST_TOOLS = new Map<string, keyof HostApi>([
    ['help-docs', 'openHelp'],
    ['import-designs', 'importDesignFiles'],
    ['interactive', 'setLiveBridge'],
]);

/** Whether the ribbon button `id`, carrying `action` when it has one, has anything to run. */
export function isToolAvailable(id: string, action?: string | null) {
    const host = typeof window === 'undefined' ? undefined : (window as Host).electronAPI;
    if (id === 'check-updates' && action === id) return typeof host?.checkForUpdates === 'function';
    if (action) return MENU_ACTIONS.has(action);
    const capability = HOST_TOOLS.get(id);
    return capability ? typeof host?.[capability] === 'function' : SHELL_COMMANDS.has(id) || !!WINDOW_REGISTRY[id]?.component;
}

/** Quick Access, the ribbon and tool search all follow the active design's timeline. */
export function useToolAvailability(): typeof isToolAvailable {
    const design = useContext(DesignContext);
    const history = design?.hasActiveDesign ? design.history : null;
    return (id, action) => {
        if (id === 'undo') return !!history && history.currentIndex > 0;
        if (id === 'redo') return !!history && history.currentIndex >= 0 && history.currentIndex + 1 < history.entries.length;
        return isToolAvailable(id, action);
    };
}
