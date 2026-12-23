import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type WindowAction = "minimize" | "maximize" | "close";
type Frame = { x: number; y: number; width: number; height: number };
export type DragGeometry = { main: Frame; tool: Frame | null };
let nextMeasure = 0;

/** Native changes to one torn-off tool or Measure panel. */
type FloatEvent = { label: string; maximized?: boolean; closed?: boolean; availableHeight?: number };

const floatListeners = new Map<string, Set<(event: FloatEvent) => void>>();
let listeningToFloats = false;

/** Calls `handler` for the events of the torn-off window `label`; returns what stops it. */
const onFloatEvent = (label: string, handler: (event: FloatEvent) => void): (() => void) => {
  if (!listeningToFloats) {
    listeningToFloats = true;
    void listen<FloatEvent>("float-window", ({ payload }) => {
      floatListeners.get(payload.label)?.forEach((each) => each(payload));
    });
  }
  const set = floatListeners.get(label) ?? new Set();
  floatListeners.set(label, set);
  set.add(handler);
  return () => {
    if (set.delete(handler) && !set.size) floatListeners.delete(label);
  };
};

/**
 * The bridge a torn-off window's own `window.electronAPI` is: the strip the tool draws in it
 * controls that window, not the main one. `label` is the window's label once Rust has named it.
 */
const floatBridge = (label: Promise<string | null>) => {
  const withLabel = (use: (label: string) => void): void => {
    void label.then((named) => named && use(named));
  };
  const watch = (maximized: boolean, callback: () => void): void =>
    withLabel((named) => {
      onFloatEvent(named, (event) => {
        if (event.maximized === maximized) callback();
      });
    });
  return {
    windowReady: (size?: { width: number; height: number }): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "show", size })),
    windowControl: (action: WindowAction | "hide"): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action })),
    startWindowDrag: (): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "drag" }).catch(console.error)),
    dragGeometry: async (start: boolean): Promise<DragGeometry | null> => {
      const named = await label;
      return named ? invoke("host_float_drag_geometry", { label: named, start }) : null;
    },
    /** Moves the window to `{x, y}` on the desktop; `{end: true}` closes a drag, which needs nothing here. */
    moveWindow: (move: { x?: number; y?: number; end?: boolean }): void => {
      if (move.end || !Number.isFinite(move.x) || !Number.isFinite(move.y)) return;
      withLabel((named) => void invoke("host_float_move", { label: named, x: move.x, y: move.y }));
    },
    onWindowMaximized: (callback: () => void): void => watch(true, callback),
    onWindowUnmaximized: (callback: () => void): void => watch(false, callback),
  };
};

/**
 * Makes `window.open` hand a tool torn out of the layout the bridge of its own window. The
 * layout names such a window `tfstudio-float-<id>`; Rust has opened the window by the time the
 * call returns, and the next label it has not given out is the window's.
 */
export const bridgeFloatWindows = (): void => {
  if ((window.open as { bridgesFloats?: boolean }).bridgesFloats) return;
  const open = window.open.bind(window);
  const bridged = (url?: string | URL, target?: string, features?: string): WindowProxy | null => {
    const child = open(url, target, features);
    if (child && target?.startsWith("tfstudio-float-")) {
      const label = invoke<string | null>("host_float_claim");
      (child as unknown as { electronAPI: unknown }).electronAPI = floatBridge(label);
    }
    return child;
  };
  bridged.bridgesFloats = true;
  window.open = bridged;
};

/** Open from the document containing the plot so a torn-off plot owns its own readout. */
export function openMeasureWindow(owner: Window, features: string) {
  const label = `float-measure-${++nextMeasure}`;
  const child = owner.open(`about:blank#${label}`, "_blank", features);
  const api = {
    ...floatBridge(Promise.resolve(label)),
    onNativeClose: (close: () => void) => onFloatEvent(label, (event) => {
      if (event.closed) close();
    }),
    onWorkHeight: (resize: (height: number) => void) => onFloatEvent(label, (event) => {
      if (event.availableHeight) resize(event.availableHeight);
    }),
    fitMeasure: (width: number, height: number, position?: { x: number; y: number }) =>
      void invoke("host_measure_size", { label, width, height, position }).catch(console.error),
  };
  return child && Object.assign(child, { electronAPI: api });
}
