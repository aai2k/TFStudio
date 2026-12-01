import { afterEach, describe, expect, it, vi } from "vitest";
import { isToolAvailable } from "./toolAvailability.js";
import { settingsCategoryIds } from "./dialogs/settings/categories.js";
import { WINDOW_REGISTRY } from "./docking/windowRegistry.js";

afterEach(() => vi.unstubAllGlobals());

describe("which ribbon buttons do something", () => {
  it("enables the shell commands and the windows that have a component", () => {
    const shellCommands = [
      "new-design", "open-project", "save", "save-as", "undo", "redo", "preferences",
      "filter-design", "stack-formula", "edge-filter", "bbm-simulator", "mono-simulator",
    ];
    for (const id of shellCommands) {
      expect(isToolAvailable(id)).toBe(true);
    }
    for (const [id, entry] of Object.entries(WINDOW_REGISTRY) as [string, { component?: unknown }][]) {
      // The Filter Design wizard is a dialog of the shell: its registry entry carries only the help page.
      if (shellCommands.includes(id) || id === "import-designs") continue;
      expect(isToolAvailable(id)).toBe(Boolean(entry.component));
    }
    for (const id of ["design-editor", "material-editor", "history", "optical-eval"]) {
      expect(isToolAvailable(id)).toBe(true);
    }
  });

  it("disables an action nothing answers", () => {
    expect(isToolAvailable("unregistered-tool")).toBe(false);
    expect(isToolAvailable("welcome", "welcome")).toBe(true);
    expect(isToolAvailable("about", "about")).toBe(true);
    expect(isToolAvailable("tutorials", "tutorials")).toBe(true);
    expect(isToolAvailable("help-docs", "docs")).toBe(false);
  });

  it("enables Help and Updates for the host that provides them", () => {
    vi.stubGlobal("electronAPI", { nativeWindows: true, openHelp: vi.fn(), checkForUpdates: vi.fn(), importDesignFiles: vi.fn(), setLiveBridge: vi.fn() });
    expect(isToolAvailable("help-docs")).toBe(true);
    expect(isToolAvailable("check-updates", "check-updates")).toBe(true);
    expect(isToolAvailable("import-designs")).toBe(true);
    expect(isToolAvailable("interactive")).toBe(true);

    vi.stubGlobal("electronAPI", { nativeWindows: false, openHelp: vi.fn() });
    expect(isToolAvailable("help-docs")).toBe(true);
    expect(isToolAvailable("check-updates", "check-updates")).toBe(false);
    expect(isToolAvailable("import-designs")).toBe(false);
    expect(isToolAvailable("interactive")).toBe(false);
  });

  it("offers formula, edge search and both monitoring simulators in the browser", () => {
    vi.stubGlobal("electronAPI", { nativeWindows: false });
    try {
      expect(isToolAvailable("stack-formula")).toBe(true);
      for (const id of ["edge-filter", "bbm-simulator", "mono-simulator"]) {
        expect(isToolAvailable(id)).toBe(true);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows host settings when the matching services are available", () => {
    vi.stubGlobal("electronAPI", { checkForUpdates: vi.fn(), listUserPaths: vi.fn() });
    expect(settingsCategoryIds()).toEqual(expect.arrayContaining(["performance", "folders"]));

    vi.stubGlobal("electronAPI", { nativeWindows: false });
    expect(settingsCategoryIds()).not.toContain("performance");
    expect(settingsCategoryIds()).not.toContain("folders");
    expect(settingsCategoryIds()).toContain("appearance");
  });
});
