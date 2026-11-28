import { afterEach, describe, expect, it, vi } from "vitest";
import { isToolAvailable } from "./toolAvailability.js";
import { WINDOW_REGISTRY } from "./docking/windowRegistry.js";

afterEach(() => vi.unstubAllGlobals());

describe("which ribbon buttons do something", () => {
  it("enables the shell commands and the windows that have a component", () => {
    const shellCommands = [
      "new-design", "open-project", "import-designs", "save", "save-as", "undo", "redo", "preferences",
      "filter-design", "stack-formula", "edge-filter", "bbm-simulator", "mono-simulator", "interactive",
    ];
    for (const id of shellCommands) {
      expect(isToolAvailable(id)).toBe(true);
    }
    for (const [id, entry] of Object.entries(WINDOW_REGISTRY) as [string, { component?: unknown }][]) {
      // The Filter Design wizard is a dialog of the shell: its registry entry carries only the help page.
      if (shellCommands.includes(id)) continue;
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
    vi.stubGlobal("electronAPI", { nativeWindows: true, openHelp: vi.fn(), checkForUpdates: vi.fn() });
    expect(isToolAvailable("help-docs")).toBe(true);
    expect(isToolAvailable("check-updates", "check-updates")).toBe(true);

    vi.stubGlobal("electronAPI", { nativeWindows: false, openHelp: vi.fn() });
    expect(isToolAvailable("help-docs")).toBe(true);
    expect(isToolAvailable("check-updates", "check-updates")).toBe(false);
  });

  it("keeps Stack Formula available in the browser demo and disables the native calculations", () => {
    vi.stubGlobal("electronAPI", { nativeWindows: false });
    try {
      expect(isToolAvailable("stack-formula")).toBe(true);
      for (const id of ["edge-filter", "bbm-simulator", "mono-simulator"]) {
        expect(isToolAvailable(id)).toBe(false);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
