import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const window = vi.hoisted(() => ({
  minimize: vi.fn(),
  toggleMaximize: vi.fn(),
  close: vi.fn(),
}));
const listen = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => window }));

import { electronApi, installElectronApi } from "./electronApi";

describe("the electronAPI bridge", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({ success: true });
    Object.values(window).forEach((mock) => mock.mockReset());
  });

  it("is where the copied components look for it", () => {
    installElectronApi();
    expect((globalThis as { electronAPI?: unknown }).electronAPI).toBe(electronApi);
  });

  it("sends script file and run requests through the script console commands", async () => {
    const script = { text: "print(1)", fileName: "script.py", filePath: null, language: "python", design: null } as const;
    await electronApi.openScriptFile("tab-1");
    await electronApi.saveScriptFile(script.text, script.fileName, script.language, "tab-1");
    await electronApi.findPython();
    await electronApi.findPython("C:\\Python\\python.exe");
    await electronApi.choosePythonFile();
    await electronApi.runScript("run-1", script);
    await electronApi.stopScript("run-1");
    expect(invoke.mock.calls).toEqual([
      ["script_console_open", { copyId: "tab-1" }],
      ["script_console_save", { request: { text: script.text, suggestedName: script.fileName, language: script.language, copyId: "tab-1" } }],
      ["script_console_find_python", { setPath: null }],
      ["script_console_find_python", { setPath: "C:\\Python\\python.exe" }],
      ["script_console_choose_python"],
      ["script_console_run", { runId: "run-1", request: script }],
      ["script_console_stop", { runId: "run-1" }],
    ]);
  });

  it("includes the prior text only for in-place saves of picked files", async () => {
    const filePath = "/user/test.js";
    const text = "console.log(1)";
    invoke.mockResolvedValueOnce({ success: true, filePath });
    await expect(electronApi.updateScriptFile(text, filePath, "javascript", "", "tab-2")).resolves.toEqual({ success: true, filePath });
    invoke.mockResolvedValueOnce({ success: false, error: "changed" });
    await expect(electronApi.updateScriptFile("", filePath, "javascript", text, "tab-2")).resolves.toEqual({ success: false, error: "changed" });
    expect(invoke.mock.calls).toEqual([
      ["script_console_save", { request: { text, suggestedName: filePath, language: "javascript", expectedText: "", copyId: "tab-2" } }],
      ["script_console_save", { request: { text: "", suggestedName: filePath, language: "javascript", expectedText: text, copyId: "tab-2" } }],
    ]);
  });

  it("distinguishes new scripts from edits and sends the saved text on mutations", async () => {
    const name = "report.py", text = "print(1)";
    await electronApi.listScripts();
    await electronApi.readScript(name);
    await electronApi.revealScript(name);
    await electronApi.writeScript(name, "");
    await electronApi.writeScript(name, text, "");
    await electronApi.renameScript(name, "new.py", text);
    await electronApi.deleteScript("new.py", text);
    await electronApi.revealScriptsFolder();
    expect(invoke.mock.calls).toEqual([
      ["script_console_library", { request: { action: "list" } }],
      ["script_console_library", { request: { action: "read", name } }],
      ["script_console_reveal", { name }],
      ["script_console_library", { request: { action: "write", name, text: "", expectedText: null } }],
      ["script_console_library", { request: { action: "write", name, text, expectedText: "" } }],
      ["script_console_library", { request: { action: "rename", name, newName: "new.py", expectedText: text } }],
      ["script_console_library", { request: { action: "delete", name: "new.py", expectedText: text } }],
      ["host_reveal_user_path", { key: "scripts" }],
    ]);
    invoke.mockResolvedValueOnce({ success: false, error: "missing" });
    await expect(electronApi.revealScriptsFolder()).rejects.toThrow("missing");
    invoke.mockRejectedValueOnce("missing");
    await expect(electronApi.revealScript(name)).rejects.toBe("missing");
  });

  it("sends each project call to its command with the arguments the main process took", async () => {
    await electronApi.loadFolders({ "d-1": "Archive/AR.tfs" });
    await electronApi.loadFolders();
    await electronApi.saveDesign("Archive/2026", { id: "d-1" }, 12.5);
    await electronApi.renameItem("Archive", "AR", "AR2", "d-1", 3);
    await electronApi.moveItem("A", "B", "AR", "d-1");
    await electronApi.deleteItem("A", "AR", "d-1", { permanent: true });
    await electronApi.createFolder("A/B");
    await electronApi.renameFolder("A", "C");
    await electronApi.deleteFolder("C", { permanent: false });
    await electronApi.showInFolder("A");
    await electronApi.openTfsPath("C:\\d\\AR.tfs", { "d-1": "A/AR.tfs" });
    await electronApi.importTfs();
    expect(invoke.mock.calls).toEqual([
      ["host_load_folders", { lastSeen: { "d-1": "Archive/AR.tfs" } }],
      ["host_load_folders", { lastSeen: null }],
      ["host_save_design", { folderId: "Archive/2026", design: { id: "d-1" }, expectedMtime: 12.5 }],
      ["host_rename_item", { folderId: "Archive", oldName: "AR", newName: "AR2", designId: "d-1", expectedMtime: 3 }],
      ["host_move_item", { fromFolderId: "A", toFolderId: "B", itemName: "AR", designId: "d-1" }],
      ["host_delete_item", { folderId: "A", itemName: "AR", designId: "d-1", options: { permanent: true } }],
      ["host_create_folder", { folderId: "A/B" }],
      ["host_rename_folder", { oldId: "A", newId: "C" }],
      ["host_delete_folder", { folderId: "C", options: { permanent: false } }],
      ["host_show_in_folder", { folderId: "A", itemName: undefined }],
      ["host_open_tfs_path", { filePath: "C:\\d\\AR.tfs", rows: { "d-1": "A/AR.tfs" } }],
      ["host_import_tfs", { rows: null }],
    ]);
  });

  it("reads and writes report templates and branding through the desktop commands", async () => {
    const preset = { name: "AR", blocks: [{ type: "notes", on: true }] };
    const branding = { company: "Optics", logoDataUrl: "data:image/png;base64,AA==" };
    await electronApi.listReportPresets();
    await electronApi.loadReportPreset(preset.name);
    await electronApi.saveReportPreset(preset);
    await electronApi.deleteReportPreset(preset.name);
    await electronApi.loadReportBranding();
    await electronApi.saveReportBranding(branding);
    expect(invoke.mock.calls).toEqual([
      ["host_report_list_presets"], ["host_report_load_preset", { name: "AR" }],
      ["host_report_save_preset", { preset }], ["host_report_delete_preset", { name: "AR" }],
      ["host_report_load_branding"], ["host_report_save_branding", { branding }],
    ]);
  });

  it("exports the Report preview and preserves its print templates", async () => {
    const html = "<html>Coating qualification</html>";
    const options = { pageSize: "Letter", headerTemplate: "QC-214", footerTemplate: "Approved" };
    await electronApi.saveReportHtml(html, "Optics.html");
    await electronApi.exportReportPdf(html, "Optics.pdf", options);
    await electronApi.loadReportLogo();
    expect(invoke.mock.calls).toEqual([
      ["host_save_report_html", { html, suggestedName: "Optics.html" }],
      ["host_export_report_pdf", { html, suggestedName: "Optics.pdf", options }],
      ["host_load_report_logo"],
    ]);
  });

  it("writes preferences by block and settings as one payload", async () => {
    await electronApi.saveAnalysisSettings({ a: 1 });
    await electronApi.saveQuickAccess(["save"]);
    await electronApi.saveToolState({ w: 1 });
    await electronApi.saveSettings({ theme: "Light" });
    await electronApi.loadSettings();
    await electronApi.loadPreferences();
    expect(invoke.mock.calls).toEqual([
      ["host_save_preferences_block", { name: "analysis", block: { a: 1 } }],
      ["host_save_preferences_block", { name: "quickAccess", block: ["save"] }],
      ["host_save_preferences_block", { name: "toolState", block: { w: 1 } }],
      ["host_save_settings", { settings: { theme: "Light" } }],
      ["host_load_settings"],
      ["host_load_preferences"],
    ]);
  });

  it("reads and writes catalogs through the catalog commands, dropping the source of a delete", async () => {
    await electronApi.loadCatalogs();
    await electronApi.saveCatalog({ id: "mine" }, 7);
    await electronApi.deleteCatalog("mine", "user", { permanent: true });
    await electronApi.scanAgfDir();
    expect(invoke.mock.calls).toEqual([
      ["host_load_catalogs"],
      ["host_save_catalog", { catalog: { id: "mine" }, expectedMtime: 7 }],
      ["host_delete_catalog", { catalogId: "mine", options: { permanent: true } }],
      ["host_scan_agf_dir"],
    ]);
  });

  it("reads and caches RefractiveIndex.info pages and reports the progress of an update", async () => {
    await electronApi.riiFetchYaml("https://example.org/page.yml");
    await electronApi.riiReadLocal("data/main/Ag/nk/Johnson.yml");
    await electronApi.riiWriteLocal("catalog-nk.yml", "- SHELF: main");
    await electronApi.riiGetStatus();
    await electronApi.riiUpdate();
    expect(invoke.mock.calls).toEqual([
      ["host_rii_fetch_yaml", { url: "https://example.org/page.yml" }],
      ["host_rii_read_local", { relativePath: "data/main/Ag/nk/Johnson.yml" }],
      ["host_rii_write_local", { relativePath: "catalog-nk.yml", text: "- SHELF: main" }],
      ["host_rii_status"],
      ["host_rii_update"],
    ]);
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    const heard: unknown[] = [];
    const stop = electronApi.onRiiUpdateProgress((info) => heard.push(info));
    expect(listen).toHaveBeenCalledWith("rii:update-progress", expect.any(Function));
    (listen.mock.calls[0]![1] as (event: { payload: unknown }) => void)({ payload: { phase: "extracting" } });
    expect(heard).toEqual([{ phase: "extracting" }]);
    await Promise.resolve();
    stop();
    expect(unlisten).toHaveBeenCalledOnce();
  });

  it("lists, chooses, moves and resets the data folder", async () => {
    await electronApi.listUserPaths();
    await electronApi.chooseUserPath();
    await electronApi.setUserPath("D:/Data");
    await electronApi.resetUserPath();
    await electronApi.revealUserPath("materials");
    await electronApi.takeDataFolderNotices();
    expect(invoke.mock.calls).toEqual([
      ["host_list_user_paths"],
      ["host_choose_user_path"],
      ["host_set_user_path", { dir: "D:/Data" }],
      ["host_reset_user_path"],
      ["host_reveal_user_path", { key: "materials" }],
      ["host_take_data_folder_notices"],
    ]);
  });

  it("asks for the folder of the process files and writes them there", async () => {
    const files = [{ filename: "a.res", content: "x" }];
    await electronApi.pickProcessSaveDir();
    await electronApi.saveProcessFiles(files, "D:/Out");
    expect(invoke.mock.calls).toEqual([
      ["host_pick_process_dir"],
      ["host_save_process_files", { files, dir: "D:/Out" }],
    ]);
  });

  it("asks Rust to run an analysis by name", async () => {
    invoke.mockResolvedValue([1, 2]);
    await expect(electronApi.analysisEvaluate("meritDisplay", { design: {} })).resolves.toEqual([1, 2]);
    expect(invoke).toHaveBeenCalledWith("host_analysis_evaluate", {
      operation: "meritDisplay",
      payload: { design: {} },
    });
  });

  it("drives the window through the Tauri window", () => {
    electronApi.windowControl("minimize");
    electronApi.windowControl("maximize");
    electronApi.windowControl("close");
    expect(window.minimize).toHaveBeenCalledOnce();
    expect(window.toggleMaximize).toHaveBeenCalledOnce();
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("gives a window opened for a torn-off tool a bridge that controls that window, and no other", async () => {
    type Bridge = {
      windowReady(size: { width: number; height: number }, minSize: { width: number; height: number }, position: { x: number; y: number }): void;
      windowControl(action: string): void;
      dragAtPointer(grab: { x: number; y: number }): Promise<unknown>;
      moveWindow(move: { x?: number; y?: number; end?: boolean }): void;
    };
    const child: { electronAPI?: Bridge } = {};
    const stranger: { electronAPI?: Bridge } = {};
    const global = globalThis as unknown as { window: { open: (...args: unknown[]) => unknown } };
    global.window.open = vi.fn((_url, name) => (name === "tfstudio-float-7" ? child : stranger));
    installElectronApi();
    invoke.mockResolvedValue("float-4");
    expect(global.window.open("", "other", "")).toBe(stranger);
    expect(stranger.electronAPI).toBeUndefined();
    expect(global.window.open("", "tfstudio-float-7", "width=600")).toBe(child);
    const size = { width: 600, height: 500 };
    const minSize = { width: 420, height: 340 };
    const position = { x: -615, y: 0 };
    child.electronAPI!.windowReady(size, minSize, position);
    child.electronAPI!.windowControl("maximize");
    child.electronAPI!.moveWindow({ x: 10, y: 20 });
    child.electronAPI!.moveWindow({ end: true });
    child.electronAPI!.moveWindow({ x: Number.NaN, y: 3 });
    const grab = { x: 185, y: 16 };
    await child.electronAPI!.dragAtPointer(grab);
    expect(invoke.mock.calls).toEqual([
      ["host_float_claim"],
      ["host_float_control", { label: "float-4", action: "show", size, minSize, position }],
      ["host_float_control", { label: "float-4", action: "maximize" }],
      ["host_float_move", { label: "float-4", x: 10, y: 20 }],
      ["host_float_drag_at_pointer", { label: "float-4", grab }],
    ]);
  });

  it("routes complete window states by label and cancels subscriptions before or after a claim", async () => {
    const child: { electronAPI?: Pick<typeof electronApi, "onWindowState"> } = {};
    globalThis.window.open = vi.fn(() => child as unknown as Window);
    installElectronApi();
    invoke.mockResolvedValue("float-4");
    listen.mockResolvedValue(vi.fn());
    globalThis.window.open("", "tfstudio-float-7");
    const heard = vi.fn();
    const stop = child.electronAPI!.onWindowState(heard);
    const retired = vi.fn();
    const stopBeforeClaim = child.electronAPI!.onWindowState(retired);
    stopBeforeClaim();
    await Promise.resolve();
    const main = vi.fn();
    const stopMain = electronApi.onWindowState(main);
    const send = listen.mock.calls.find(([name]) => name === "float-window")![1];
    send({ payload: { label: "main", maximized: true } });
    send({ payload: { label: "main", minimized: false } });
    send({ payload: { label: "main", maximized: true, minimized: false } });
    send({ payload: { label: "float-4", maximized: true, minimized: false } });
    send({ payload: { label: "float-5", maximized: false, minimized: true } });
    send({ payload: { label: "float-4", availableHeight: 700 } });
    send({ payload: { label: "float-4", maximized: false, minimized: true } });
    expect(retired).not.toHaveBeenCalled();
    stop();
    stopMain();
    send({ payload: { label: "main", maximized: false, minimized: true } });
    send({ payload: { label: "float-4", maximized: false, minimized: false } });
    expect(main.mock.calls).toEqual([[{ maximized: true, minimized: false }]]);
    expect(heard.mock.calls).toEqual([
      [{ maximized: true, minimized: false }],
      [{ maximized: false, minimized: true }],
    ]);
  });

  it("reads the initial state once and ignores a snapshot overtaken by a native change or disposal", async () => {
    vi.resetModules();
    listen.mockResolvedValue(vi.fn());
    const { onMainWindowState } = await import("./floatWindows");
    const initial = { maximized: true, minimized: false, origin: { x: 260, y: 60 } };
    const next = { maximized: false, minimized: true };
    const heard = vi.fn();
    invoke.mockResolvedValue(initial);
    const moved = vi.fn();
    const stop = onMainWindowState(heard, moved);
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith(initial));
    expect(moved).toHaveBeenCalledWith(initial.origin);
    expect(invoke).toHaveBeenCalledWith("host_window_state", { label: "main" });
    stop();

    const send = listen.mock.calls.find(([name]) => name === "float-window")![1];
    let resolve!: (value: typeof initial) => void;
    invoke.mockReturnValue(new Promise(done => { resolve = done; }));
    const retired = vi.fn();
    const release = onMainWindowState(heard, moved);
    const dispose = onMainWindowState(retired);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    dispose();
    send({ payload: { label: "main", origin: { x: 302, y: 81 } } });
    send({ payload: { label: "main", ...next } });
    resolve(initial);
    await Promise.resolve();
    release();
    expect(heard.mock.calls).toEqual([[initial], [next]]);
    expect(moved.mock.calls).toEqual([[initial.origin], [{ x: 302, y: 81 }]]);
    expect(retired).not.toHaveBeenCalled();
  });

  it("opens each Measure panel from its own plot without claiming the next torn-off window", async () => {
    const open = vi.fn().mockReturnValueOnce({}).mockReturnValueOnce({}).mockReturnValue(null);
    const owner = { open } as unknown as Window;
    const first = electronApi.openMeasureWindow(owner, "width=258")!;
    const second = electronApi.openMeasureWindow(owner, "width=258")!;
    const [one, two] = open.mock.calls.map(([url]) => url.split("#")[1]);
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^about:blank#float-measure-\d+$/), "_blank", "width=258");
    expect(one).not.toEqual(two);
    first.electronAPI.fitMeasure(258, 220, { x: -420, y: 120 });
    first.electronAPI.startWindowDrag();
    second.electronAPI.windowControl("hide");
    await Promise.resolve();
    expect(invoke.mock.calls).toEqual([
      ["host_measure_size", { label: one, width: 258, height: 220, position: { x: -420, y: 120 } }],
      ["host_float_control", { label: one, action: "drag" }],
      ["host_float_control", { label: two, action: "hide" }],
    ]);
    expect(electronApi.openMeasureWindow(owner, "")).toBeNull();
  });

  it("reports display and close events only to the matching Measure panel", async () => {
    // Each app instance subscribes to the native stream only once.
    vi.resetModules();
    const { electronApi: instance } = await import("./electronApi");
    const open = vi.fn((_url: string) => ({}));
    const { electronAPI } = instance.openMeasureWindow({ open } as unknown as Window, "")!;
    const label = open.mock.calls[0]![0].split("#")[1];
    const close = vi.fn(), height = vi.fn();
    const stopClose = electronAPI.onNativeClose(close);
    const stopHeight = electronAPI.onWorkHeight(height);
    const notify = listen.mock.calls.find(([name]) => name === "float-window")![1];
    notify({ payload: { label: "float-0", closed: true } });
    notify({ payload: { label, availableHeight: 720 } });
    expect(height).toHaveBeenCalledWith(720);
    expect(close).not.toHaveBeenCalled();
    notify({ payload: { label, closed: true } });
    stopClose();
    stopHeight();
    notify({ payload: { label, closed: true } });
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps a late preview dismissal tied to its own drag", () => {
    const first = electronApi.dragGhost!, next = electronApi.dragGhost!;
    const opts = { x: 1, y: 2, title: "T" };
    first.show(opts);
    first.move({ x: 30, y: 40, overPane: true });
    next.show(opts);
    first.hide();
    next.hide();
    const drag = invoke.mock.calls[0]![1].drag;
    expect(invoke.mock.calls).toEqual([
      ["host_drag_ghost_show", { drag, opts }],
      ["host_drag_ghost_move", { drag, x: 30, y: 40, overPane: true }],
      ["host_drag_ghost_show", { drag: drag + 1, opts }],
      ["host_drag_ghost_hide", { drag }],
      ["host_drag_ghost_hide", { drag: drag + 1 }],
    ]);
  });

  it("reads tool transparency independently of how the window moves", () => {
    expect(electronApi.transparentTools).toBe(false);
    vi.stubGlobal("__TFSTUDIO_TRANSPARENT_TOOLS__", true);
    try {
      expect(electronApi.transparentTools).toBe(true);
      expect(electronApi.nativeWindowDrag).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses the child's native drag and withholds the desktop preview on Wayland", async () => {
    vi.stubGlobal("__TFSTUDIO_NATIVE_WINDOW_DRAG__", true);
    try {
      expect(electronApi.nativeWindowDrag).toBe(true);
      expect(electronApi.dragGhost).toBeUndefined();
      const child: { electronAPI?: { startWindowDrag(): void; dragGeometry(start: boolean): Promise<unknown> } } = {};
      globalThis.window.open = vi.fn(() => child as unknown as Window);
      installElectronApi();
      invoke.mockResolvedValue("float-7");
      globalThis.window.open("", "tfstudio-float-7");
      child.electronAPI!.startWindowDrag();
      await child.electronAPI!.dragGeometry(true);
      await child.electronAPI!.dragGeometry(false);
      await vi.waitFor(() => expect(invoke.mock.calls).toEqual([
        ["host_float_claim"],
        ["host_float_control", { label: "float-7", action: "drag" }],
        ["host_float_drag_geometry", { label: "float-7", start: true }],
        ["host_float_drag_geometry", { label: "float-7", start: false }],
      ]));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers the development items, and toggles the main window's developer tools in Rust", async () => {
    await expect(electronApi.getDevAllowed()).resolves.toBe(true);
    electronApi.toggleDevTools();
    expect(invoke.mock.calls).toEqual([["host_toggle_devtools"]]);
  });

  it("tells Rust the page has drawn, which shows the main window", () => {
    electronApi.windowReady();
    expect(invoke.mock.calls).toEqual([["host_window_ready"]]);
  });

  it("gives the windows the theme's background through Rust", () => {
    electronApi.setWindowBackground("#1f2022");
    expect(invoke.mock.calls).toEqual([["host_set_window_background", { color: "#1f2022" }]]);
  });

  it("says a tool can have a window of its own", () => {
    expect(electronApi.nativeWindows).toBe(true);
  });

  it("passes the desktop live opt-in to the native command", async () => {
    invoke.mockResolvedValue({ open: true });
    await expect(electronApi.setLiveBridge(true)).resolves.toEqual({ open: true });
    expect(invoke).toHaveBeenCalledWith("live_listen", { enabled: true });
  });

  it("passes the requested help page and locale to the native manual", () => {
    electronApi.openHelp({ anchor: "index", locale: "zh" });
    electronApi.openHelp({ anchor: "analysis/wavelength-angle-map", locale: "zh" });
    electronApi.openHelp({ anchor: "analysis/wavelength-angle-map", locale: "it" });
    electronApi.openHelp({ anchor: "../invalid", locale: "en" });
    expect(invoke.mock.calls).toEqual([
      ["host_open_help", { anchor: "index", locale: "zh" }],
      ["host_open_help", { anchor: "analysis/wavelength-angle-map", locale: "zh" }],
      ["host_open_help", { anchor: "analysis/wavelength-angle-map", locale: "it" }],
      ["host_open_help", { anchor: "../invalid", locale: "en" }],
    ]);
  });

  it("passes the release check to the desktop host", async () => {
    const result = { ok: false, current: "2.2.0", reason: "rate-limited" };
    invoke.mockResolvedValue(result);
    await expect(electronApi.checkForUpdates()).resolves.toEqual(result);
    expect(invoke.mock.calls).toEqual([["host_check_for_updates"]]);
  });
});
