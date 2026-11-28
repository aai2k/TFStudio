import { act } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAppSettings } from "./useAppSettings.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function openSettings(loaded: Record<string, unknown>) {
  const saveSettings = vi.fn().mockResolvedValue({ success: true });
  vi.stubGlobal("electronAPI", { loadSettings: async () => loaded, saveSettings });
  const notify = vi.fn();
  const hook = renderHook(() => useAppSettings(notify));
  return { ...hook, notify, saveSettings };
}

describe("the installed settings on first launch", () => {
  it("loads existing values without rewriting them and saves only the settings the user changes", async () => {
    const { result, saveSettings } = openSettings({
      success: true, exists: true,
      settings: { theme: "Charcoal", pythonPath: "C:/Python/python.exe", skippedVersion: "2.1.0", olderTool: { column: 4 } },
    });
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    expect(result.current.theme).toBe("Charcoal");
    expect(saveSettings).not.toHaveBeenCalled();
    await act(async () => { result.current.setPythonPath(""); });
    expect(saveSettings).toHaveBeenCalledExactlyOnceWith({ pythonPath: "" });
    await act(async () => { result.current.setSkippedVersion(null); });
    expect(saveSettings).toHaveBeenLastCalledWith({ skippedVersion: null });
    await act(async () => { result.current.setUpdateCheckEnabled(false); });
    expect(saveSettings).toHaveBeenLastCalledWith({ updateCheckEnabled: false });
  });

  it("records the initial settings only when the host confirmed the file was missing", async () => {
    const { saveSettings } = openSettings({ success: true, exists: false, settings: { theme: "Light", locale: "en" } });
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
    expect(saveSettings).toHaveBeenCalledWith(expect.objectContaining({ theme: "Light", windowBackground: expect.any(String) }));
  });

  it("does not save defaults after a read error and reports a refused edit", async () => {
    const { result, notify, saveSettings } = openSettings({ success: false, error: "invalid settings" });
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    expect(saveSettings).not.toHaveBeenCalled();
    saveSettings.mockResolvedValue({ success: false, error: "invalid settings" });
    await act(async () => { result.current.setPythonPath("C:/Python/python.exe"); });
    expect(notify).toHaveBeenCalledWith({ type: "error", message: expect.stringContaining("invalid settings") });
    saveSettings.mockResolvedValue({ success: true });
    await act(async () => { result.current.setUpdateCheckEnabled(false); });
    expect(saveSettings).toHaveBeenLastCalledWith({ updateCheckEnabled: false, pythonPath: "C:/Python/python.exe" });
  });
});
