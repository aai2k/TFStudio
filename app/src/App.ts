/**
 * The app shell: the title bar, the ribbon, the project explorer and the
 * docking workspace, with the dialogs on top.
 *
 * It owns no behaviour of its own. Each hook below owns one part of the app's
 * state and hands back what the shell draws and what the commands call.
 */

import { useNativeWindowState, WindowVisibilityProvider } from './components/windows/windowVisibility.js';
import { TitleBar } from './components/TitleBar.js';
import { Toolbar } from './components/Toolbar.js';
import { ProjectExplorer } from './components/panels/ProjectExplorer.js';
import { DockingLayout } from './components/docking/DockingLayout.js';
import { AppModals } from './components/AppModals.js';
import { useNoticeStack } from './components/ui/MessageNotification.js';
import { SpectralMonitor } from './components/SpectralMonitor.js';
import { DesignProvider } from './state/DesignContext.js';
import { announceRefreshAll } from './state/refreshAll.js';
import { AnalysisSettingsProvider } from './state/AnalysisSettingsContext.js';
import { UpdateProvider } from './components/ui/UpdateContext.js';
import { loadCatalogsFromDisk } from './utils/materials/catalogStartup.js';
import { useCatalogSaveFailures } from './utils/materials/useCatalogSaveFailures.js';
import { useAppSettings } from './hooks/useAppSettings.js';
import { useDesignStore } from './hooks/useDesignStore.js';
import { useWorkspaceLayout } from './hooks/useWorkspaceLayout.js';
import { useProjectTree } from './hooks/useProjectTree.js';
import { useWelcomeAndTutorials } from './hooks/useWelcomeAndTutorials.js';
import { useAppDialogs } from './hooks/useAppDialogs.js';
import { AppShortcut, useAppCommands } from './hooks/useAppCommands.js';
import { useNativeContextMenu } from './components/ui/nativeContextMenu.js';
import { desktopWindowBorder } from './components/ui/ownerWindow.js';
import { LiveBridgeHost, startInteractive } from './components/live/LiveBridgeHost.js';
import type { InputDialog } from './components/dialogs/InputDialog.js';

declare const React: typeof import('react');
const { createElement: h, useState, useEffect, useRef } = React;

export const App = () => {
    useNativeContextMenu(document);
    const { maximized, minimized } = useNativeWindowState(window);
    const [inputDialog, setInputDialog] = useState<Parameters<typeof InputDialog>[0]['inputDialog']>(null);
    const {
        notices: messageNotifications, notify: setMessageNotification, dismiss: dismissMessage,
    } = useNoticeStack();

    const [liveReady, setLiveReady] = useState(false);
    const liveAvailable = !!(window as Window & { electronAPI?: { setLiveBridge?: unknown } }).electronAPI?.setLiveBridge;
    const settings = useAppSettings(setMessageNotification, liveReady);
    const {
        c, t, theme, locale, ribbonStyle, quickAccess, devAllowed,
        analysisSettings, settingsLoaded, appVersion,
        updateCheckEnabled, skippedVersion, setSkippedVersion,
        gamesUnlocked,
    } = settings;

    const store     = useDesignStore({
        onSessionFull: () => setMessageNotification({ type: 'error', message: t.dialogs.sessionFull }),
    });
    const workspace = useWorkspaceLayout(store.activeDesignId);
    const project   = useProjectTree({
        store,
        openTool: workspace.openTool,
        onRestoreLayout: workspace.restoreLayout,
        setInputDialog: setInputDialog as unknown as Parameters<typeof useProjectTree>[0]['setInputDialog'], setMessageNotification, t,
    });
    const welcome   = useWelcomeAndTutorials({
        addItem: project.addItem,
        addItemFromDesign: project.addItemFromDesign,
        folders: project.folders,
        createTopFolder: project.createTopFolder,
        openTool: workspace.openTool,
        applyPreset: workspace.applyPreset,
        locale, t,
    });
    const dialogs = useAppDialogs();
    const { handleMenuAction, handleToolAction, onShortcut } = useAppCommands({
        store, project, workspace, dialogs, welcome, locale, gamesUnlocked,
        onInteractive: () => void startInteractive(liveReady, t, setMessageNotification),
    });

    useEffect(() => { loadCatalogsFromDisk(); }, []);
    useCatalogSaveFailures(t, setMessageNotification, setInputDialog as unknown as Parameters<typeof useCatalogSaveFailures>[2]);

    // Main-process directory getters switch immediately after a successful
    // Settings change. The whole data folder moves at once, so both registries
    // are reloaded in the same interaction and every following command refers
    // to the new root. A move goes into an empty folder after every design was
    // saved, so the designs are the ones already open: their undo history comes
    // back from the session, and the selected design stays selected, its id
    // being the same.
    const handleUserPathChanged = async () => {
        await project.loadFoldersFromDisk({ restoreLayout: false });
        await loadCatalogsFromDisk();
    };

    // Refresh all: files put into the data folder outside the app show up
    // without a restart, which would close every window, and every open window
    // computes again from them (state/refreshAll.js). A press while one
    // refresh is still reading is dropped rather than run over it.
    const refreshing = useRef(false);
    const refreshAll = async () => {
        if (refreshing.current) return;
        refreshing.current = true;
        try {
            // The catalogs are reloaded between the folder read and its merge,
            // so the windows render once with both. Null while a whole load of
            // the data folder runs; that load reads the catalogs itself.
            const changedIds = await project.refreshFoldersFromDisk(loadCatalogsFromDisk as unknown as () => Promise<void>);
            if (changedIds) announceRefreshAll(changedIds);
        } finally {
            refreshing.current = false;
        }
    };

    // The empty workspace's New design button: creates and opens a design and
    // arranges the default Filter-Design layout.
    const createProjectFromEmpty = () => {
        project.addItem();
        workspace.applyPreset('filter-design');
    };

    // ── Derived ───────────────────────────────────────────────────────────────
    const activeDesign  = store.activeDesignId ? store.designs[store.activeDesignId] : null;
    const isActiveDirty = store.activeDesignId ? !!store.dirtyDesigns[store.activeDesignId] : false;

    // Lightweight signature of the active design's front stack — drives tutorial
    // "run" gates (Next unlocks when the optimizer changes layer count/thickness).
    const frontLayers  = activeDesign?.frontLayers || [];
    const designLayers = frontLayers.length;
    const designSig    = activeDesign
        ? `${designLayers}|${Math.round(frontLayers.reduce((s, l) => s + (Number(l.thickness) || 0), 0))}`
        : '';

    // ── Render ────────────────────────────────────────────────────────────────

    return h(AnalysisSettingsProvider, { initial: analysisSettings },
        h(DesignProvider, {
            activeDesignId:   store.activeDesignId,
            designs:          store.designs,
            folders:          project.folders,
            onDesignChange:   store.handleDesignChange,
            getDesignState:   store.getDesignState,
            editRevisions:    store.editRevisions,
            onCheckpoint:     store.pushCheckpoint,
            historyView:      store.historyView,
            onJumpToHistory:  store.jumpToHistory,
        },
        h(UpdateProvider, {
            c, t,
            enabled: updateCheckEnabled,
            ready: settingsLoaded && !!appVersion,
            skippedVersion,
            onSkipVersion: setSkippedVersion,
            appVersion,
        },
        h('div', {
            style: {
                display: 'flex', flexDirection: 'column', height: '100vh',
                border: desktopWindowBorder(c.border),
                backgroundColor: c.bg, color: c.text,
                fontFamily: 'system-ui, -apple-system, sans-serif'
            }
        },
            h(TitleBar,  { c, t, isMaximized: maximized, onMenuAction: handleMenuAction, activeDesign: activeDesign as Parameters<typeof TitleBar>[0]['activeDesign'], isDirty: isActiveDirty, onToolAction: handleToolAction, quickAccess: quickAccess as Parameters<typeof TitleBar>[0]['quickAccess'], onRefreshAll: refreshAll }),
            h(Toolbar,   { c, t, onToolAction: handleToolAction, onMenuAction: handleMenuAction, devAllowed, ribbonStyle, ribbonLayout: settings.ribbonLayout, gamesUnlocked }),
            h('div', { style: { display: 'flex', flex: 1, overflow: 'hidden' } },
                h(ProjectExplorer, {
                    c, t,
                    folders:              project.folders,
                    selectedFolder:       project.selectedFolder,
                    selectedItem:         project.selectedItem,
                    selectedItems:        project.selectedItems,
                    handleItemClick:      project.handleItemClick,
                    setSelectedFolder:    project.setSelectedFolder,
                    toggleFolderExpanded: project.toggleFolderExpanded,
                    setAllFoldersExpanded: project.setAllFoldersExpanded,
                    addItem:              project.addItem,
                    duplicateItem:        project.duplicateItem,
                    removeSelectedItems:  project.removeSelectedItems,
                    addFolder:            project.addFolder,
                    renameFolder:         project.renameFolder,
                    renameItem:           project.renameItem,
                    removeFolder:         project.removeFolder,
                    moveItemsToFolder:    project.moveItemsToFolder,
                    moveFolder:           project.moveFolder,
                    showInFileManager:    project.showInFileManager as unknown as Parameters<typeof ProjectExplorer>[0]['showInFileManager'],
                    dirtyDesigns:         store.dirtyDesigns,
                    setInputDialog,
                    // Opening a design is a request to look at it, so it focuses
                    // the Design Editor already on screen rather than docking a
                    // second one. A double-click fires this once on top of two
                    // row clicks, and the ribbon is still the way to ask for a
                    // second editor.
                    onOpenDesign: (item: NonNullable<typeof project.selectedItem>) => {
                        project.setSelectedItem(item);
                        workspace.openTool('design-editor', { focusExisting: true });
                    }
                }),
                h(WindowVisibilityProvider, { visible: !minimized },
                h(AppShortcut.Provider, { value: onShortcut }, h(DockingLayout, {
                    c, theme, t, locale,
                    toolRequests:       workspace.toolRequests,
                    layoutRequest:      workspace.layoutRequest,
                    onWindowListChange: workspace.setOpenWindowIds,
                    onCreateProject:    createProjectFromEmpty,
                    onCreateDesign:     project.createDesignFromWindow as unknown as Parameters<typeof DockingLayout>[0]['onCreateDesign'],
                    setInputDialog: setInputDialog as unknown as Parameters<typeof DockingLayout>[0]['setInputDialog'],
                    ribbonStyle
                })))
            ),
            h(SpectralMonitor, { c, t }),
            h(LiveBridgeHost, { c, t, store, project, notify: setMessageNotification, onReady: setLiveReady, available: liveAvailable }),
            h(AppModals, {
                c, t, settings, dialogs, welcome, project,
                activeDesignId: store.activeDesignId,
                designSig, designLayers,
                onUserPathChanged: handleUserPathChanged,
                inputDialog, messageNotifications,
                onDismissMessage: dismissMessage,
            })
        )
        )
        )
    );
};
