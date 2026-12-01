import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const listen = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));

import { electronApi } from "./electronApi";

describe("a design file another start of the app hands over", () => {
  beforeEach(() => {
    invoke.mockReset();
    listen.mockReset();
  });

  it("waits for the listener before draining the startup queue", async () => {
    const unlisten = vi.fn();
    let register = () => {};
    listen.mockImplementation(() => new Promise<() => void>((resolve) => {
      register = () => resolve(unlisten);
    }));
    invoke.mockResolvedValue(["first.tfs", "second.tfs"]);
    const opened: string[] = [];
    const stop = electronApi.onOpenFile((file) => { opened.push(file); });
    expect(listen).toHaveBeenCalledWith("open-file", expect.any(Function));
    expect(invoke).not.toHaveBeenCalled();
    register();
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledExactlyOnceWith("host_take_pending_open_files");
      expect(opened).toEqual(["first.tfs", "second.tfs"]);
    });
    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("drains a later request after finishing the previous batch", async () => {
    let notify = () => {};
    listen.mockImplementation((_name, handler: () => void) => {
      notify = handler;
      return Promise.resolve(vi.fn());
    });
    invoke.mockResolvedValueOnce(["first.tfs"]).mockResolvedValueOnce(["second.tfs"]);
    const opened: string[] = [];
    let finishFirst = () => {};
    const first = new Promise<void>((resolve) => { finishFirst = resolve; });
    const stop = electronApi.onOpenFile(async (file) => {
      opened.push(file);
      if (file === "first.tfs") await first;
    });
    await vi.waitFor(() => expect(opened).toEqual(["first.tfs"]));
    notify();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(1);
    finishFirst();
    await vi.waitFor(() => expect(opened).toEqual(["first.tfs", "second.tfs"]));
    stop();
  });

  it("is dropped even when the listener was asked to stop before it was in place", async () => {
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    electronApi.onOpenFile(() => {})();
    await Promise.resolve();
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
  });
});
