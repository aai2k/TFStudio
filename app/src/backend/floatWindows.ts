import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type WindowAction = "minimize" | "maximize" | "close";
export type NativeWindowState = { maximized: boolean; minimized: boolean };
type WindowSize = { width: number; height: number };
type Point = { x: number; y: number };
type Frame = { x: number; y: number; width: number; height: number };
export type DragGeometry = { main: Frame; tool: Frame | null };
let nextMeasure = 0;

/** Native changes to the main window, a torn-off tool or a Measure panel. */
type FloatEvent = Partial<NativeWindowState> & { label: string; origin?: Point; closed?: boolean; availableHeight?: number };

const floatListeners = new Map<string, Set<(event: FloatEvent) => void>>();
let listeningToFloats: Promise<() => void> | undefined;

/** Return a disposer for this window's events. */
const onFloatEvent = (label: string, handler: (event: FloatEvent) => void): (() => void) => {
  listeningToFloats ??= listen<FloatEvent>("float-window", ({ payload }) => {
    floatListeners.get(payload.label)?.forEach((each) => each(payload));
  });
  const set = floatListeners.get(label) ?? new Set();
  floatListeners.set(label, set);
  set.add(handler);
  return () => {
    if (set.delete(handler) && !set.size) floatListeners.delete(label);
  };
};

type StateListener = (state: NativeWindowState) => void;

const watchWindowState = (label: string, callback: StateListener, moved?: (origin: Point) => void) => {
  let awaitingInitial = true;
  let awaitingOrigin = !!moved;
  const stop = onFloatEvent(label, ({ maximized, minimized, origin }) => {
    if (origin) {
      awaitingOrigin = false;
      moved?.(origin);
    }
    if (typeof maximized === "boolean" && typeof minimized === "boolean") {
      awaitingInitial = false;
      callback({ maximized, minimized });
    }
  });
  // Subscribe before reading the initial state. A newer event takes precedence.
  void listeningToFloats?.then(async () => {
    if (!awaitingInitial && !awaitingOrigin) return;
    const state = await invoke<(NativeWindowState & { origin?: Point }) | null>("host_window_state", { label });
    if (awaitingOrigin && state?.origin) moved?.(state.origin);
    if (awaitingInitial && state) callback(state);
  }).catch(console.error);
  return () => {
    awaitingInitial = false;
    awaitingOrigin = false;
    stop();
  };
};

export const onMainWindowState = (callback: StateListener, moved?: (origin: Point) => void) =>
  watchWindowState("main", callback, moved);

/**
 * The bridge a torn-off window's own `window.electronAPI` is: the strip the tool draws in it
 * controls that window, not the main one. `label` is the window's label once Rust has named it.
 */
const floatBridge = (label: Promise<string | null>) => {
  const withLabel = (use: (label: string) => void): void => {
    void label.then((named) => named && use(named));
  };
  return {
    windowReady: (size?: WindowSize, minSize?: WindowSize, position?: Point): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "show", size, minSize, position })),
    windowControl: (action: WindowAction | "hide" | "fade" | "unfade"): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action })),
    startWindowDrag: (): void =>
      withLabel((named) => void invoke("host_float_control", { label: named, action: "drag" }).catch(console.error)),
    dragGeometry: async (start: boolean): Promise<DragGeometry | null> => {
      const named = await label;
      return named ? invoke("host_float_drag_geometry", { label: named, start }) : null;
    },
    dragAtPointer: async (grab: Point): Promise<Point | null> => {
      const named = await label;
      return named ? invoke("host_float_drag_at_pointer", { label: named, grab }) : null;
    },
    /** Moves the window to `{x, y}` on the desktop; `{end: true}` closes a drag, which needs nothing here. */
    moveWindow: (move: { x?: number; y?: number; end?: boolean }): void => {
      if (move.end || !Number.isFinite(move.x) || !Number.isFinite(move.y)) return;
      withLabel((named) => void invoke("host_float_move", { label: named, x: move.x, y: move.y }));
    },
    onWindowState: (callback: StateListener, moved?: (origin: Point) => void) => {
      // The tool can dock again before the host returns its window label.
      let active = true;
      let stop: (() => void) | undefined;
      withLabel((named) => {
        if (active) stop = watchWindowState(named, callback, moved);
      });
      return () => {
        active = false;
        stop?.();
      };
    },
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
