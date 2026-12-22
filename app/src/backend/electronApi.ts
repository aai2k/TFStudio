// The bridge the copied TFStudio interface talks to. The JavaScript app's main process answers
// these calls through Electron; here each one is a Tauri command, or the Tauri window.
//
// The copied components check for a method before they use it (`window.electronAPI?.x`), so a
// method that has no counterpart yet is left out and the feature it serves is not shown.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { appInfo } from "./index";
import { liveLinkApi } from "./liveLink.js";
import { scriptConsoleApi } from "./scriptConsole.js";
import type { HelpRequest } from "./help.js";

/** What the project and settings calls answer: `success`, then what the call returns. */
type Answer = { success: boolean; [key: string]: unknown };
type ReportFileAnswer = { success?: boolean; canceled?: boolean; path?: string; dataUrl?: string; error?: string };
type UpdateAnswer = { ok: true; current: string; tag: string; notes: string; url: string }
  | { ok: false; current: string; reason: string };

type WindowAction = "minimize" | "maximize" | "close";
let nextMeasure = 0;

const windowControl = async (action: WindowAction): Promise<void> => {
  const window = getCurrentWindow();
  if (action === "minimize") await window.minimize();
  else if (action === "maximize") await window.toggleMaximize();
  else await window.close();
};

/** Calls `callback` whenever the window becomes maximized (`maximized`) or stops being. */
const onWindowMaximizedChange = (maximized: boolean, callback: () => void): void => {
  const window = getCurrentWindow();
  let last: boolean | null = null;
  void window.onResized(async () => {
    const now = await window.isMaximized();
    if (now !== last) {
      last = now;
      if (now === maximized) callback();
    }
  });
};

/** What Rust says of a torn-off window: it was maximized or restored. */
type FloatEvent = { label: string; maximized: boolean };

const floatListeners = new Map<string, Set<(event: FloatEvent) => void>>();
let listeningToFloats = false;

/** Calls `handler` for the events of the torn-off window `label`; returns what stops it. */
const onFloatEvent = (label: string, handler: (event: FloatEvent) => void): (() => void) => {
  if (!listeningToFloats) {
    listeningToFloats = true;
    void listen<FloatEvent>("float-window", ({ payload }) => {
      floatListeners.get(payload.label)?.forEach((each) => each(payload));
    });
  }
  const set = floatListeners.get(label) ?? new Set();
  floatListeners.set(label, set);
  set.add(handler);
  return () => set.delete(handler);
};

/**
 * The bridge a torn-off window's own `window.electronAPI` is: the strip the tool draws in it
 * controls that window, not the main one. `label` is the window's label once Rust has named it.
 */
const floatBridge = (label: Promise<string | null>) => {
  const withLabel = (use: (label: string) => void): void => {
    void label.then((named) => named && use(named));
  };
  const watch = (maximized: boolean, callback: () => void): void =>
    withLabel((named) => {
      onFloatEvent(named, (event) => {
        if (event.maximized === maximized) callback();
      });
    });
  return {
    windowReady: (): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "show" })),
    windowControl: (action: WindowAction | "hide"): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action })),
    startWindowDrag: (): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "drag" }).catch(console.error)),
    /** Moves the window to `{x, y}` on the desktop; `{end: true}` closes a drag, which needs nothing here. */
    moveWindow: (move: { x?: number; y?: number; end?: boolean }): void => {
      if (move.end || !Number.isFinite(move.x) || !Number.isFinite(move.y)) return;
      withLabel((named) => void invoke("host_float_move", { label: named, x: move.x, y: move.y }));
    },
    onWindowMaximized: (callback: () => void): void => watch(true, callback),
    onWindowUnmaximized: (callback: () => void): void => watch(false, callback),
  };
};

/**
 * Makes `window.open` hand a tool torn out of the layout the bridge of its own window. The
 * layout names such a window `tfstudio-float-<id>`; Rust has opened the window by the time the
 * call returns, and the next label it has not given out is the window's.
 */
const bridgeFloatWindows = (): void => {
  if ((window.open as { bridgesFloats?: boolean }).bridgesFloats) return;
  const open = window.open.bind(window);
  const bridged = (url?: string | URL, target?: string, features?: string): WindowProxy | null => {
    const child = open(url, target, features);
    if (child && target?.startsWith("tfstudio-float-")) {
      const label = invoke<string | null>("host_float_claim");
      (child as unknown as { electronAPI: unknown }).electronAPI = floatBridge(label);
    }
    return child;
  };
  bridged.bridgesFloats = true;
  window.open = bridged;
};

const hostPlatform = (): string => {
  const platform = navigator.platform.toLowerCase();
  if (platform.startsWith("win")) return "win32";
  if (platform.startsWith("mac")) return "darwin";
  return "linux";
};

export const electronApi = {
  setLiveBridge: liveLinkApi.listen,
  ...scriptConsoleApi,
  getAppVersion: async (): Promise<string> => (await appInfo()).version,
  /** Every build has the developer tools, so the app menu always offers its development items. */
  getDevAllowed: async (): Promise<boolean> => true,
  /** Opens the developer tools of the main window, or closes them (on Windows they close from their own window). */
  toggleDevTools: (): void => {
    void invoke("host_toggle_devtools");
  },
  /** Tells the app the page has drawn its first frame, which shows the main window (hidden until then). */
  windowReady: (): void => {
    void invoke("host_window_ready");
  },
  /** Gives every window the theme's background (`#rrggbb`), for the edge a resize exposes and for windows opened later. */
  setWindowBackground: (color: string): void => {
    void invoke("host_set_window_background", { color });
  },
  platform: hostPlatform(),
  /** This host can give a tool a top-level window of its own, so a tab may be torn out of the layout. */
  nativeWindows: true,
  /** Open from the document containing the plot so a torn-off plot owns its own readout. */
  openMeasureWindow(owner: Window, features: string) {
    const label = `float-measure-${++nextMeasure}`;
    const child = owner.open(`about:blank#${label}`, "_blank", features);
    const api = {
      ...floatBridge(Promise.resolve(label)),
      fitMeasure: (width: number, height: number, position?: { x: number; y: number }) =>
        void invoke("host_measure_size", { label, width, height, position }).catch(console.error),
    };
    return child && Object.assign(child, { electronAPI: api });
  },
  /** GTK has opened a Wayland display, where the compositor owns window placement. */
  get nativeWindowDrag(): boolean {
    return (window as Window & { __TFSTUDIO_NATIVE_WINDOW_DRAG__?: boolean }).__TFSTUDIO_NATIVE_WINDOW_DRAG__ === true;
  },
  /**
   * The preview that follows the cursor while a docked tool is dragged. It is a window of its own
   * so that it stays visible past the main window's edge, which is where a tear-off is aimed.
   */
  get dragGhost() {
    if (this.nativeWindowDrag) return undefined;
    return {
      show: (opts: unknown): void => {
        void invoke("host_drag_ghost_show", { opts });
      },
      move: (point: { x: number; y: number }): void => {
        void invoke("host_drag_ghost_move", { x: point.x, y: point.y });
      },
      hide: (): void => {
        void invoke("host_drag_ghost_hide");
      },
    };
  },

  windowControl: (action: WindowAction): void => {
    void windowControl(action);
  },
  onWindowMaximized: (callback: () => void): void => onWindowMaximizedChange(true, callback),
  onWindowUnmaximized: (callback: () => void): void => onWindowMaximizedChange(false, callback),
  openExternal: (url: string): void => {
    void invoke("host_open_external", { url });
  },
  openHelp: (options?: HelpRequest): void => {
    void invoke("host_open_help", { ...options });
  },
  checkForUpdates: (): Promise<UpdateAnswer> => invoke("host_check_for_updates"),

  /** Runs a named analysis on a payload (a design and what to compute) in Rust. Rejects with the reason. */
  analysisEvaluate: (operation: string, payload: unknown): Promise<unknown> =>
    invoke("host_analysis_evaluate", { operation, payload }),

  riiFetchYaml: (url: string): Promise<Answer> => invoke("host_rii_fetch_yaml", { url }),
  riiReadLocal: (relativePath: string): Promise<Answer> => invoke("host_rii_read_local", { relativePath }),
  riiWriteLocal: (relativePath: string, text: string): Promise<Answer> =>
    invoke("host_rii_write_local", { relativePath, text }),
  riiGetStatus: (): Promise<Answer> => invoke("host_rii_status"),
  riiUpdate: (): Promise<Answer> => invoke("host_rii_update"),
  /** Calls `callback` with each phase of an update of the offline database; returns what stops listening. */
  onRiiUpdateProgress: (callback: (info: unknown) => void): (() => void) => {
    let stop: (() => void) | undefined;
    let stopped = false;
    void listen("rii:update-progress", (event) => callback(event.payload)).then((unlisten) => {
      if (stopped) unlisten();
      else stop = unlisten;
    });
    return () => {
      stopped = true;
      stop?.();
    };
  },

  listUserPaths: (): Promise<Answer> => invoke("host_list_user_paths"),
  chooseUserPath: (): Promise<Answer> => invoke("host_choose_user_path"),
  setUserPath: (dir: string): Promise<Answer> => invoke("host_set_user_path", { dir }),
  resetUserPath: (): Promise<Answer> => invoke("host_reset_user_path"),
  revealUserPath: (key?: string): Promise<Answer> => invoke("host_reveal_user_path", { key }),
  takeDataFolderNotices: (): Promise<unknown[]> => invoke("host_take_data_folder_notices"),

  loadCatalogs: (): Promise<Answer> => invoke("host_load_catalogs"),
  saveCatalog: (catalog: unknown, expectedMtime?: number, mode?: "create" | "scan" | "refresh"): Promise<Answer> =>
    invoke("host_save_catalog", { catalog, expectedMtime, ...(mode && { mode }) }),
  recordAgfSource: (id: string, uid: string, source: { sourceFile: string; sourceSize: number; sourceMtime: number }): Promise<void> =>
    invoke("host_record_agf_source", { id, uid, source }),
  deleteCatalog: (catalogId: string, _source?: string, options?: unknown): Promise<Answer> =>
    invoke("host_delete_catalog", { catalogId, options }),
  getCatalogsDir: (): Promise<string> => invoke("host_catalogs_dir"),
  scanAgfDir: (): Promise<Answer> => invoke("host_scan_agf_dir"),
  importCatalogAgf: (): Promise<Answer> => invoke("host_import_catalog_agf"),
  importMaterialFiles: (): Promise<Answer> => invoke("host_import_material_files"),

  listMFPresets: (): Promise<Answer> => invoke("host_preset_list", { storeName: "meritFunctions" }),
  loadMFPreset: (name: string): Promise<Answer> => invoke("host_preset_load", { storeName: "meritFunctions", name }),
  saveMFPreset: (preset: unknown, options?: unknown): Promise<Answer> =>
    invoke("host_preset_save", { storeName: "meritFunctions", preset, options }),
  deleteMFPreset: (name: string, options?: unknown): Promise<Answer> =>
    invoke("host_preset_delete", { storeName: "meritFunctions", name, options }),
  listQualifierPresets: (): Promise<Answer> => invoke("host_preset_list", { storeName: "qualifiers" }),
  loadQualifierPreset: (name: string): Promise<Answer> => invoke("host_preset_load", { storeName: "qualifiers", name }),
  saveQualifierPreset: (preset: unknown, options?: unknown): Promise<Answer> =>
    invoke("host_preset_save", { storeName: "qualifiers", preset, options }),
  deleteQualifierPreset: (name: string, options?: unknown): Promise<Answer> =>
    invoke("host_preset_delete", { storeName: "qualifiers", name, options }),
  listCoatings: (): Promise<Answer> => invoke("host_preset_list", { storeName: "coatings" }),
  loadCoating: (name: string): Promise<Answer> => invoke("host_preset_load", { storeName: "coatings", name }),
  saveCoating: (entry: unknown, options?: unknown): Promise<Answer> =>
    invoke("host_preset_save", { storeName: "coatings", preset: entry, options }),
  deleteCoating: (name: string, options?: unknown): Promise<Answer> =>
    invoke("host_preset_delete", { storeName: "coatings", name, options }),
  packCoating: (text: string, suggestedName: string, title: string) =>
    invoke<{ success: true; filePath: string } | { success: false; canceled?: boolean; error?: string }>(
      "host_coating_pack", { text, suggestedName, title }
    ),
  listReportPresets: (): Promise<Answer> => invoke("host_report_list_presets"),
  loadReportPreset: (name: string): Promise<Answer> => invoke("host_report_load_preset", { name }),
  saveReportPreset: (preset: unknown): Promise<Answer> => invoke("host_report_save_preset", { preset }),
  deleteReportPreset: (name: string): Promise<Answer> => invoke("host_report_delete_preset", { name }),
  loadReportBranding: (): Promise<Answer> => invoke("host_report_load_branding"),
  saveReportBranding: (branding: unknown): Promise<Answer> => invoke("host_report_save_branding", { branding }),
  loadIntegralPresets: (): Promise<Answer> => invoke("host_integrals_load_all"),
  saveIntegralPreset: (preset: unknown): Promise<Answer> => invoke("host_integrals_save", { preset }),
  deleteIntegralPreset: (key: string): Promise<Answer> => invoke("host_integrals_delete", { key }),
  zemaxPickCoatingFile: (): Promise<Answer> => invoke("host_zemax_pick_coating_file"),
  zemaxSaveCoatingFile: (text: string, suggestedName?: string): Promise<Answer> =>
    invoke("host_zemax_save_coating_file", { text, suggestedName }),
  codevPickCoatingFile: (): Promise<Answer> => invoke("host_codev_pick_coating_file"),
  codevSaveCoatingFile: (text: string, suggestedName?: string): Promise<Answer> =>
    invoke("host_codev_save_coating_file", { text, suggestedName }),
  spectrumPickFile: (multiple?: boolean): Promise<Answer> => invoke("host_spectrum_pick_file", { multiple }),
  spectrumSaveFile: (text: string, suggestedName?: string): Promise<Answer> =>
    invoke("host_spectrum_save_file", { text, suggestedName }),

  saveChartPicture: (dataUrl: string, suggestedName: string, title: string): Promise<boolean> =>
    invoke("host_save_chart_picture", { dataUrl, suggestedName, title }),
  saveReportHtml: (html: string, suggestedName: string): Promise<ReportFileAnswer> =>
    invoke("host_save_report_html", { html, suggestedName }),
  exportReportPdf: (html: string, suggestedName: string, options: object): Promise<ReportFileAnswer> =>
    invoke("host_export_report_pdf", { html, suggestedName, options }),
  loadReportLogo: (): Promise<ReportFileAnswer> => invoke("host_load_report_logo"),

  loadSettings: (): Promise<Answer> => invoke("host_load_settings"),
  saveSettings: (settings: unknown): Promise<Answer> => invoke("host_save_settings", { settings }),
  importVscodeTheme: (): Promise<Answer> => invoke("host_import_vscode_theme"),
  loadPreferences: (): Promise<Answer> => invoke("host_load_preferences"),
  saveAnalysisSettings: (block: unknown): Promise<Answer> =>
    invoke("host_save_preferences_block", { name: "analysis", block }),
  saveQuickAccess: (block: unknown): Promise<Answer> =>
    invoke("host_save_preferences_block", { name: "quickAccess", block }),
  saveToolState: (block: unknown): Promise<Answer> =>
    invoke("host_save_preferences_block", { name: "toolState", block }),

  loadFolders: (lastSeen?: unknown): Promise<Answer> => invoke("host_load_folders", { lastSeen: lastSeen ?? null }),
  saveDesign: (folderId: string, design: unknown, expectedMtime?: number): Promise<Answer> =>
    invoke("host_save_design", { folderId, design, expectedMtime }),
  importTfs: (rows?: unknown): Promise<Answer> => invoke("host_import_tfs", { rows: rows ?? null }),
  importDesignFiles: (): Promise<Answer> => invoke("host_import_design_files"),
  pickMacleodDatabase: (): Promise<Answer> => invoke("host_pick_macleod_database"),
  pickProcessSaveDir: (): Promise<Answer> => invoke("host_pick_process_dir"),
  saveProcessFiles: (files: unknown, dir: string): Promise<Answer> => invoke("host_save_process_files", { files, dir }),
  /** Delivers queued and future design files in order. Returns what stops listening. */
  onOpenFile: (callback: (file: string) => void | Promise<void>): (() => void) => {
    let stop: (() => void) | undefined;
    let stopped = false;
    let draining = Promise.resolve();
    const drain = () => {
      draining = draining.then(async () => {
        if (stopped) return;
        const files = await invoke<string[]>("host_take_pending_open_files");
        for (const file of files) {
          await Promise.resolve().then(() => callback(file)).catch((error) => console.error(error));
        }
      }).catch((error) => console.error(error));
    };
    void listen("open-file", drain).then((unlisten) => {
      if (stopped) { void unlisten(); return; }
      stop = unlisten;
      drain();
    }).catch((error) => {
      console.error(error);
    });
    return () => {
      stopped = true;
      void stop?.();
    };
  },
  openTfsPath: (filePath: string, rows?: unknown): Promise<Answer> =>
    invoke("host_open_tfs_path", { filePath, rows: rows ?? null }),
  deleteItem: (folderId: string, itemName: string, designId?: string, options?: unknown): Promise<Answer> =>
    invoke("host_delete_item", { folderId, itemName, designId, options }),
  renameItem: (
    folderId: string,
    oldName: string,
    newName: string,
    designId?: string,
    expectedMtime?: number,
  ): Promise<Answer> => invoke("host_rename_item", { folderId, oldName, newName, designId, expectedMtime }),
  moveItem: (fromFolderId: string, toFolderId: string, itemName: string, designId?: string): Promise<Answer> =>
    invoke("host_move_item", { fromFolderId, toFolderId, itemName, designId }),
  createFolder: (folderId: string): Promise<Answer> => invoke("host_create_folder", { folderId }),
  renameFolder: (oldId: string, newId: string): Promise<Answer> => invoke("host_rename_folder", { oldId, newId }),
  deleteFolder: (folderId: string, options?: unknown): Promise<Answer> =>
    invoke("host_delete_folder", { folderId, options }),
  showInFolder: (folderId: string, itemName?: string): Promise<Answer> =>
    invoke("host_show_in_folder", { folderId, itemName }),
};

/** Puts the bridge where the copied components look for it. */
export function installElectronApi(): void {
  (window as unknown as { electronAPI: typeof electronApi }).electronAPI = electronApi;
  bridgeFloatWindows();
}
