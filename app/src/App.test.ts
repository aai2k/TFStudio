import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.js";
import { WINDOW_REGISTRY } from "./components/docking/windowRegistry.js";
import { setCurrentLocale } from "./constants/locales/index.js";

const design = {
  id: "d-1",
  name: "AR",
  substrate: { material: "builtin:BK7", thickness: 1 },
  incidentMedium: "builtin:Air",
  exitMedium: "builtin:Air",
  frontLayers: [{ id: "l1", material: "builtin:MgF2", thickness: 100, locked: false }],
  backLayers: [],
};

const answer = (value: Record<string, unknown>) => vi.fn().mockResolvedValue({ success: true, ...value });

/** What the window gets from Rust: a project tree with one design, no settings, no catalogs. */
function installBridge() {
  const bridge = {
    platform: "win32",
    getAppVersion: vi.fn().mockResolvedValue("0.1.0"),
    getDevAllowed: vi.fn().mockResolvedValue(false),
    windowControl: vi.fn(),
    onWindowState: vi.fn(),
    loadSettings: answer({ settings: { theme: "Charcoal", locale: "en", ribbonStyle: "minimalist" } }),
    saveSettings: answer({}),
    loadPreferences: answer({ prefs: { analysis: {}, quickAccess: null, toolState: {} } }),
    saveQuickAccess: answer({}),
    saveToolState: answer({}),
    saveAnalysisSettings: answer({}),
    loadCatalogs: answer({ catalogs: {}, mtimes: {}, unreadable: [] }),
    scanAgfDir: answer({ files: [] }),
    loadFolders: answer({
      folders: [{ id: "Fixtures", name: "Fixtures", expanded: true, items: [{ id: "d-1", name: "AR", design, mtime: 1 }] }],
      unreadable: 0,
      unreadFiles: [],
      fallback: false,
    }),
    saveDesign: answer({ mtime: 2 }),
    importDesignFiles: vi.fn().mockResolvedValue({ success: false, canceled: true }),
    onOpenFile: vi.fn(() => () => {}),
    analysisEvaluate: vi.fn().mockRejectedValue(new Error("not asked in this test")),
  };
  (globalThis as { electronAPI?: unknown }).electronAPI = bridge;
  return bridge;
}

describe("the copied shell with a mocked backend", () => {
  beforeEach(() => {
    localStorage.setItem("tfstudio-welcome-seen", "1");
    class FakeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeObserver);
    installBridge();
  });
  afterEach(() => {
    cleanup();
    setCurrentLocale("en");
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("draws the ribbon and the project tree Rust read from the data folder", async () => {
    await act(async () => {
      render((await import("react")).createElement(App));
    });
    await waitFor(() => expect(screen.getByText("Fixtures")).toBeTruthy());
    expect(screen.getByText("AR")).toBeTruthy();
    const ribbon = within(document.querySelector<HTMLElement>(".tf-ribbon")!);
    expect(ribbon.getByRole("button", { name: "New" })).toBeTruthy();
    expect(ribbon.getByRole("button", { name: "Preferences" })).toBeTruthy();
    const bridge = (globalThis as unknown as { electronAPI: ReturnType<typeof installBridge> }).electronAPI;
    expect(bridge.loadFolders).toHaveBeenCalled();
    expect(bridge.loadSettings).toHaveBeenCalled();
  });

  it("saves the ribbon layout from Preferences for an existing profile", async () => {
    const bridge = installBridge();
    await act(async () => { render((await import("react")).createElement(App)); });
    const ribbon = document.querySelector(".tf-ribbon")!;
    expect(ribbon.getAttribute("data-layout")).toBe("grouped");
    fireEvent.click(screen.getByRole("button", { name: "Preferences" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Ribbon layout" }), { target: { value: "classic" } });
    expect(ribbon.getAttribute("data-layout")).toBe("classic");
    await waitFor(() => expect(bridge.saveSettings).toHaveBeenCalledWith({ ribbonLayout: "classic" }));
  });

  it("waits for the main window to be restored before starting a docked calculation", async () => {
    const bridge = installBridge();
    const stop = vi.fn();
    bridge.onWindowState.mockReturnValue(stop);
    const { unmount } = render((await import("react")).createElement(App));
    await screen.findByText("Fixtures");
    expect(bridge.onWindowState).toHaveBeenCalledOnce();
    const report = bridge.onWindowState.mock.calls[0]![0];
    act(() => report({ minimized: true, maximized: false }));
    fireEvent.click(screen.getByRole("button", { name: "Analysis" }));
    fireEvent.click(document.querySelector('[data-tour="ribbon-button-antireflection-limit"]')!);
    expect(bridge.analysisEvaluate).not.toHaveBeenCalled();
    act(() => report({ minimized: false, maximized: false }));
    await waitFor(() => expect(bridge.analysisEvaluate).toHaveBeenCalledWith("antireflectionLimit", expect.any(Object)));
    expect(bridge.analysisEvaluate).toHaveBeenCalledOnce();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("opens both Miscellaneous analyses from the ribbon with no design open", async () => {
    const bridge = installBridge();
    bridge.loadFolders.mockResolvedValue({ success: true, folders: [] });
    await act(async () => { render((await import("react")).createElement(App)); });
    const ribbon = within(document.querySelector<HTMLElement>(".tf-ribbon")!);
    fireEvent.click(screen.getByRole("button", { name: "Analysis" }));
    const tolerances = ribbon.getByText("Tolerance");
    const miscellaneous = ribbon.getByText("Miscellaneous");
    expect(tolerances.compareDocumentPosition(miscellaneous) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const [command, operation] of [
      ["antireflection-limit", "antireflectionLimit"],
      ["tilted-admittances", "tiltedAdmittances"],
    ]) {
      fireEvent.click(document.querySelector(`[data-tour="ribbon-button-${command}"]`)!);
      await waitFor(() => expect(bridge.analysisEvaluate).toHaveBeenCalledWith(operation, expect.any(Object)));
    }
  });

  it("applies the Welcome ribbon style immediately and saves it independently of layout", async () => {
    localStorage.removeItem("tfstudio-welcome-seen");
    const bridge = installBridge();
    await act(async () => { render((await import("react")).createElement(App)); });
    const picker = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Ribbon Style" });
    expect(picker.value).toBe("minimalist");
    fireEvent.change(picker, { target: { value: "multicolor" } });
    expect(document.querySelector(".tf-ribbon .tf-multicolor-icon")).toBeTruthy();
    expect(document.querySelector(".tf-ribbon")?.getAttribute("data-layout")).toBe("grouped");
    await waitFor(() => expect(bridge.saveSettings).toHaveBeenCalledWith({ ribbonStyle: "multicolor" }));
  });

  it.each([
    { settings: {}, layout: "grouped", style: "multicolor" },
    { settings: { ribbonLayout: "classic" }, layout: "classic", style: "multicolor" },
    { settings: { ribbonStyle: "colorful" }, layout: "grouped", style: "colorful" },
  ])("opens Welcome and the ribbon with $layout layout and $style icons", async ({ settings, layout, style }) => {
    localStorage.removeItem("tfstudio-welcome-seen");
    const bridge = installBridge();
    bridge.loadSettings.mockResolvedValue({ success: true, settings });
    await act(async () => { render((await import("react")).createElement(App)); });
    expect((await screen.findByRole<HTMLSelectElement>("combobox", { name: "Ribbon layout" })).value).toBe(layout);
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Ribbon Style" }).value).toBe(style);
    expect(document.querySelector(".tf-ribbon")?.getAttribute("data-layout")).toBe(layout);
    expect(document.querySelector(".tf-ribbon-command")?.getAttribute("data-icon-style")).toBe(style);
  });

  it("shows the ribbon layout and both choices in Chinese on Welcome", async () => {
    localStorage.removeItem("tfstudio-welcome-seen");
    const bridge = installBridge();
    bridge.loadSettings.mockResolvedValue({ success: true, settings: { locale: "zh" } });
    await act(async () => { render((await import("react")).createElement(App)); });
    const layout = await screen.findByRole<HTMLSelectElement>("combobox", { name: "功能区布局" });
    expect(Array.from(layout.options, option => option.label)).toEqual(["经典", "分组"]);
  });

  it.each(["adaptive", "stacked"])("opens a saved %s layout with the related commands grouped", async previous => {
    const bridge = installBridge();
    bridge.loadSettings.mockResolvedValue({ success: true, settings: { ribbonLayout: previous } });
    await act(async () => { render((await import("react")).createElement(App)); });
    const ribbon = document.querySelector(".tf-ribbon")!;
    expect(ribbon.getAttribute("data-layout")).toBe("grouped");
    const undo = ribbon.querySelector('[data-tour="ribbon-button-undo"]')!;
    expect([...undo.parentElement!.children].map(el => el.textContent)).toEqual(["Undo", "Redo", "History"]);
    fireEvent.click(screen.getByRole("button", { name: /^Analysis$/ }));
    const sensitivity = ribbon.querySelector('[data-tour="ribbon-button-sensitivity"]')!;
    expect([...sensitivity.parentElement!.children].map(el => el.textContent)).toEqual(["Sensitivity", "Turning points", "Systematic Deviations"]);
    fireEvent.click(screen.getByRole("button", { name: /^Help$/ }));
    expect(ribbon.querySelector("[data-command-stack]")).toBeNull();
  });

  it("leaves a button whose window is not copied disabled and an available one enabled", async () => {
    await act(async () => {
      render((await import("react")).createElement(App));
    });
    const button = (id: string) => document.querySelector(`[data-tour="ribbon-button-${id}"]`) as HTMLButtonElement;
    await waitFor(() => expect(button("design-editor")).toBeTruthy());
    expect(button("environment-previous").disabled).toBe(true);
    expect(button("environment-next").disabled).toBe(true);
    expect(button("design-editor").disabled).toBe(false);
    expect(button("material-editor").disabled).toBe(false);
    const notCopied = Object.entries(WINDOW_REGISTRY).find(([id, entry]) => !("component" in entry) && button(id))?.[0];
    if (notCopied) expect(button(notCopied).disabled).toBe(true);
    expect(button("import-designs").disabled).toBe(false);
  });
});
