import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, renderHook } from "@testing-library/react";
import { PopoutWindow, toClientPoint, toScreenPoint } from "./PopoutWindow.js";
import { useNativeWindowState } from "../windows/windowVisibility.js";

declare const React: { createElement: (...args: unknown[]) => unknown };

/** A stand-in for the window `window.open` gives: a page of its own, and the bridge the app puts on it. */
function openedWindow() {
  const frame = document.createElement("iframe");
  document.body.appendChild(frame);
  const win = frame.contentWindow as Window & { electronAPI?: unknown; close: () => void };
  const windowControl = vi.fn();
  const windowReady = vi.fn();
  win.electronAPI = { windowControl, windowReady };
  const close = vi.fn();
  win.close = close;
  return { win, windowControl, windowReady, close, frame };
}

describe("a tool in a window of its own, when it comes home or is closed", () => {
  let opened: ReturnType<typeof openedWindow>;

  beforeEach(() => {
    opened = openedWindow();
    vi.spyOn(window, "open").mockReturnValue(opened.win);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    opened.frame.remove();
  });

  const mount = (bounds = {}) =>
    render(React.createElement(PopoutWindow, { id: "t-1", title: "Optical Evaluation", bounds }, "content") as never);

  it("uses the native origin for tear-off and docking when WebKit reports the screen origin", () => {
    let move!: (origin: { x: number; y: number }) => void;
    opened.win.electronAPI = {
      onWindowState: (_report: unknown, moved: typeof move) => { move = moved; return vi.fn(); },
    };
    const hook = renderHook(() => useNativeWindowState(opened.win));
    move({ x: 260, y: 60 });
    expect(toScreenPoint(opened.win, 180, 99)).toEqual({ x: 440, y: 159 });
    expect(toClientPoint(opened.win, 440, 159)).toEqual({ x: 180, y: 99 });
    move({ x: -610, y: 10 });
    expect(toClientPoint(opened.win, -430, 109)).toEqual({ x: 180, y: 99 });
    hook.unmount();
  });

  it("reveals the native window after the tool is mounted and a frame has passed", () => {
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    mount({ width: 577.2, height: 730.4, left: -634.8, top: 0 });
    expect(window.open).toHaveBeenCalledWith("", "tfstudio-float-t-1", "width=577,height=730,left=-635,top=0");
    expect(opened.win.document.body.textContent).toContain("content");
    expect(opened.windowReady).not.toHaveBeenCalled();
    requestFrame.mock.calls[0]![0](0);
    expect(opened.windowReady).not.toHaveBeenCalled();
    requestFrame.mock.calls[1]![0](16);
    expect(opened.windowReady).toHaveBeenCalledTimes(1);
    expect(opened.windowReady).toHaveBeenCalledWith({ width: 577, height: 730 }, undefined, { x: -635, y: 0 });
  });

  it("asks the host to close the OS window, since closing its page leaves the window behind", () => {
    const view = mount();
    expect(window.open).toHaveBeenCalledWith("", "tfstudio-float-t-1", expect.stringContaining("width="));
    expect(opened.windowControl).not.toHaveBeenCalled();
    view.unmount();
    expect(opened.windowControl).toHaveBeenCalledWith("close");
    expect(opened.close).toHaveBeenCalled();
  });

  it("updates the title without reopening the window or recreating its tool", () => {
    const draw = (title: string) => React.createElement(PopoutWindow, { id: "t-1", title },
      React.createElement("span", null, "content")) as never;
    const view = render(draw("Group Delay / GDD"));
    const tool = opened.win.document.body.querySelector("span");
    expect(tool).toBeTruthy();
    view.rerender(draw("22% · Group Delay / GDD"));
    expect(opened.win.document.title).toBe("22% · Group Delay / GDD");
    expect(opened.win.document.body.querySelector("span")).toBe(tool);
    expect(window.open).toHaveBeenCalledOnce();
  });

  it("closes the page as well when the window has no bridge", () => {
    delete (opened.win as { electronAPI?: unknown }).electronAPI;
    mount().unmount();
    expect(opened.close).toHaveBeenCalled();
  });

  it("does not take the closing of the window by the user for a second close", () => {
    const onClose = vi.fn();
    const view = render(
      React.createElement(PopoutWindow, { id: "t-2", title: "x", bounds: {}, onClose }, "content") as never,
    );
    opened.win.dispatchEvent(new Event("beforeunload"));
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    opened.win.dispatchEvent(new Event("beforeunload"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
