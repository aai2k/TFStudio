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

  it("reaches the callback as the open-file event says, until the listener is dropped", async () => {
    const unlisten = vi.fn();
    let deliver: (event: { payload: string }) => void = () => {};
    listen.mockImplementation((_name: string, handler: typeof deliver) => {
      deliver = handler;
      return Promise.resolve(unlisten);
    });
    const opened: string[] = [];
    const stop = electronApi.onOpenFile((file: string) => opened.push(file));
    expect(listen).toHaveBeenCalledWith("open-file", expect.any(Function));
    deliver({ payload: "C:\\designs\\AR.tfs" });
    expect(opened).toEqual(["C:\\designs\\AR.tfs"]);
    await Promise.resolve();
    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("is dropped even when the listener was asked to stop before it was in place", async () => {
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    electronApi.onOpenFile(() => {})();
    await Promise.resolve();
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("is asked for the file of the start through the command that keeps it", async () => {
    invoke.mockResolvedValue("C:\\designs\\AR.tfs");
    await expect(electronApi.takePendingOpenFile()).resolves.toBe("C:\\designs\\AR.tfs");
    expect(invoke).toHaveBeenCalledWith("host_take_pending_open_file");
  });
});
