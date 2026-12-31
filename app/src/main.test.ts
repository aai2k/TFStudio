import { act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("./backend/electronApi.ts", () => ({ installElectronApi: vi.fn() }));
vi.mock("./App.js", () => ({ App: () => "Workspace" }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
  document.body.replaceChildren();
});

async function start(platform: string, hidden: boolean) {
  const root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  const windowReady = vi.fn(() => root.textContent);
  vi.stubGlobal("electronAPI", { platform, windowReady });
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  const frames = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  await act(async () => { await import("./main.js"); });
  return { windowReady, frames };
}

it("shows a committed Linux shell even when hidden WebKit pauses animation frames", async () => {
  const { windowReady, frames } = await start("linux", true);
  expect(windowReady).toHaveBeenCalledOnce();
  expect(windowReady).toHaveReturnedWith("Workspace");
  expect(frames).not.toHaveBeenCalled();
});

it.each([["win32", true], ["darwin", true], ["linux", false]] as const)(
  "keeps the first paint before reveal on %s (hidden %s)", async (platform, hidden) => {
    const { windowReady, frames } = await start(platform, hidden);
    frames.mock.calls[0]![0](0);
    expect(windowReady).not.toHaveBeenCalled();
    frames.mock.calls[1]![0](16);
    expect(windowReady).toHaveBeenCalledOnce();
  },
);
