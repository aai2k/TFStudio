import { act } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App.js";
import { WINDOW_REGISTRY } from "./components/docking/windowRegistry.js";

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
    onWindowMaximized: vi.fn(),
    onWindowUnmaximized: vi.fn(),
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
    takePendingOpenFile: vi.fn().mockResolvedValue(null),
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
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("draws the ribbon and the project tree Rust read from the data folder", async () => {
    await act(async () => {
      render((await import("react")).createElement(App));
    });
    await waitFor(() => expect(screen.getByText("Fixtures")).toBeTruthy());
    expect(screen.getByText("AR")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByText("Preferences")).toBeTruthy();
    const bridge = (globalThis as unknown as { electronAPI: ReturnType<typeof installBridge> }).electronAPI;
    expect(bridge.loadFolders).toHaveBeenCalled();
    expect(bridge.loadSettings).toHaveBeenCalled();
  });

  it("leaves a button whose window is not copied disabled and an available one enabled", async () => {
    await act(async () => {
      render((await import("react")).createElement(App));
    });
    const button = (id: string) => document.querySelector(`[data-tour="ribbon-button-${id}"]`) as HTMLButtonElement;
    await waitFor(() => expect(button("design-editor")).toBeTruthy());
    expect(button("design-editor").disabled).toBe(false);
    expect(button("material-editor").disabled).toBe(false);
    const notCopied = Object.entries(WINDOW_REGISTRY).find(([id, entry]) => !("component" in entry) && button(id))?.[0];
    if (notCopied) expect(button(notCopied).disabled).toBe(true);
    expect(button("import-designs").disabled).toBe(false);
  });
});
