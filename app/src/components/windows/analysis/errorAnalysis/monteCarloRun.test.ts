import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { releaseWindowCopy, WindowCopyProvider } from "../../windowSession.js";
import { startMonteCarloRun } from "./monteCarloRun.js";
import { executeRun, useErrorAnalysis } from "./useErrorAnalysis.js";
import { errorAnalysisSession } from "./sessionState.js";
import { trialThicknessPatch } from "./trialReplay.js";
import { makeDefaultDesign } from "../../../../utils/io/newDesign.js";
import { ANALYSIS_DEFAULTS } from "../../../../constants/analysisDefaults.js";

const design = {
  name: "AR",
  incidentMedium: "builtin:Air",
  exitMedium: "builtin:Air",
  substrate: { material: "builtin:BK7", thickness: 1 },
  frontLayers: [{ id: "a", material: "builtin:TiO2", thickness: 100, locked: false }],
  backLayers: [],
};
const params = { lambdaStart: 400, lambdaEnd: 500, lambdaStep: 50, theta: 0, polarization: "avg" };

type Call = { operation: string; payload: Record<string, unknown> };

it("offers all available desktop threads and only Auto on the browser", () => {
  const { threads } = ANALYSIS_DEFAULTS.errorAnalysis.enums;
  try {
    vi.stubGlobal("electronAPI", { nativeWindows: true, optimizerThreads: 24 });
    expect(threads.def).toBe("auto");
    expect(threads.options).toHaveLength(25);
    expect(threads.options.at(-1)).toBe("24");
    vi.stubGlobal("electronAPI", { nativeWindows: false, optimizerThreads: 1 });
    expect(threads.options).toEqual(["auto"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("startMonteCarloRun", () => {
  const calls: Call[] = [];
  let finish: (result: unknown) => void = () => {};
  let acceptStop = true;

  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    acceptStop = true;
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      analysisEvaluate: (operation: string, payload: Record<string, unknown>) => {
        calls.push({ operation, payload });
        if (operation === "monteCarloRun") return new Promise((resolve) => { finish = resolve; });
        if (operation === "monteCarloProgress") return Promise.resolve({ i: 4, total: 10 });
        if (operation === "monteCarloStop") return Promise.resolve(acceptStop);
        return Promise.resolve(true);
      },
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
  });

  it("asks for the run under an id, reports the progress the backend gives, and resolves with the result", async () => {
    const heard: unknown[] = [];
    const run = startMonteCarloRun(design, params, { char: "R", nTrials: 10, seed: 1 }, (p: unknown) => heard.push(p));
    const started = calls.find((c) => c.operation === "monteCarloRun")!;
    expect(started.payload.runId).toEqual(expect.stringMatching(/^mc-/));
    expect(started.payload.options).toMatchObject({ char: "R", nTrials: 10, seed: 1 });

    await vi.advanceTimersByTimeAsync(400);
    expect(calls.some((c) => c.operation === "monteCarloProgress" && c.payload.runId === started.payload.runId)).toBe(true);
    expect(heard).toContainEqual({ i: 4, total: 10 });

    finish({ nTrials: 10 });
    await expect(run.done).resolves.toEqual({ nTrials: 10 });
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(400);
    expect(calls.length).toBe(before);
  });

  it("stops the run by its id and keeps the result of the trials done, or drops it", async () => {
    const kept = startMonteCarloRun(design, params, { nTrials: 10 });
    const id = calls.find((c) => c.operation === "monteCarloRun")!.payload.runId;
    kept.stop();
    expect(calls.some((c) => c.operation === "monteCarloStop" && c.payload.runId === id)).toBe(true);
    finish({ nTrials: 3 });
    await expect(kept.done).resolves.toEqual({ nTrials: 3 });

    const dropped = startMonteCarloRun(design, params, { nTrials: 10 });
    dropped.stop({ keep: false });
    finish({ nTrials: 3 });
    await expect(dropped.done).resolves.toBeNull();
  });

  it("keeps the submitted design and grid when their source objects change", async () => {
    const active = structuredClone(design);
    const grid = { ...params };
    const run = startMonteCarloRun(active, grid, { char: "R", nTrials: 10 });
    active.frontLayers[0]!.thickness = 150;
    grid.theta = 45;
    expect(run.snapshot.design.frontLayers[0]?.thickness).toBe(100);
    expect(run.snapshot.params.theta).toBe(0);
    finish({ nTrials: 10 });
    await run.done;
  });

  it("retries Stop if the backend has yet to register the run", async () => {
    acceptStop = false;
    const run = startMonteCarloRun(design, params, { nTrials: 10 });
    run.stop();
    await Promise.resolve();
    acceptStop = true;
    await vi.advanceTimersByTimeAsync(450);
    expect(calls.filter(call => call.operation === "monteCarloStop")).toHaveLength(2);
    finish({ nTrials: 3 });
    await expect(run.done).resolves.toEqual({ nTrials: 3 });
  });

  it("stores a run on its own design after switching tabs", async () => {
    const make = (id: string) => ({ ...makeDefaultDesign(id, id), frontLayers: design.frontLayers });
    const first = make("original");
    const second = make("switched");
    const { result, rerender, unmount } = renderHook(({ active }) => useErrorAnalysis({
      design: active, evalMode: "front", noLayersMessage: "no layers",
    }), { initialProps: { active: first } });
    try {
      let completed: Promise<void>;
      await act(async () => {
        completed = result.current.handleRun();
        await vi.advanceTimersByTimeAsync(0);
      });
      rerender({ active: second });
      await act(async () => {
        finish({ nTrials: 3 });
        await completed;
      });
      expect(result.current.result).toBeNull();
      expect(errorAnalysisSession.peek(first).result?.nTrials).toBe(3);
    } finally {
      unmount();
      errorAnalysisSession.reset(first);
      errorAnalysisSession.reset(second);
    }
  });

  it("stops a closed copy's sampling and discards late results", async () => {
    const active = { ...makeDefaultDesign("AR", "closed-copy"), frontLayers: design.frontLayers };
    const copyId = "closed-monte-carlo";
    const { result, unmount } = renderHook(() => useErrorAnalysis({
      design: active, evalMode: "front", noLayersMessage: "no layers",
    }), { wrapper: ({ children }) => createElement(WindowCopyProvider, { copyId }, children) });
    let completed: Promise<void>;
    try {
      await act(async () => {
        completed = result.current.handleRun();
        await vi.advanceTimersByTimeAsync(0);
      });
      const request = calls.find(call => call.operation === "monteCarloRun")!;
      act(() => releaseWindowCopy(copyId));
      expect(calls).toContainEqual({ operation: "monteCarloStop", payload: { runId: request.payload.runId } });
      await act(async () => {
        finish({ nTrials: 3 });
        await completed;
      });
      expect(errorAnalysisSession.peek(active, copyId).result).toBeNull();
    } finally {
      unmount();
      releaseWindowCopy(copyId);
    }
  });
});

it("keeps sampling, view evaluation and Stop attached to the same window copy across remounts", async () => {
  vi.useFakeTimers();
  const active = { ...makeDefaultDesign("AR", "relayout-design"), frontLayers: design.frontLayers };
  const copyId = "moving-monte-carlo";
  const calls: Call[] = [];
  let finishSampling: (value: object) => void = () => {};
  let finishView: (value: object) => void = () => {};
  let progress = { i: 4, total: 10 };
  const host = window as unknown as { electronAPI?: unknown };
  host.electronAPI = {
    analysisEvaluate(operation: string, payload: Record<string, unknown>) {
      calls.push({ operation, payload });
      if (operation === "monteCarloRun") return new Promise<object>(resolve => { finishSampling = resolve; });
      if (operation === "monteCarloView") return new Promise<object>(resolve => { finishView = resolve; });
      return Promise.resolve(operation === "monteCarloProgress" ? progress : true);
    },
  };
  const wrapper = ({ children }: { children: ReactNode }) => createElement(WindowCopyProvider, { copyId }, children);
  const mount = () => renderHook(() => useErrorAnalysis({ design: active, evalMode: "front", noLayersMessage: "no layers" }), { wrapper });
  const requests = (operation: string) => calls.filter(call => call.operation === operation);
  const records = Array.from({ length: 5 }, (_, i) => ({ i: i + 1, dThkF: [i] }));
  const spread = { x: [500], mean: [40], theory: [40], stdev: [0], envLower: [40], envUpper: [40], validCounts: [5] };
  let hook = mount();
  try {
    await act(async () => {
      void hook.result.current.handleRun();
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(hook.result.current.progress).toEqual({ i: 4, total: 10 });
    hook.unmount();
    progress = { i: 5, total: 10 };
    await vi.advanceTimersByTimeAsync(200);
    hook = mount();
    expect(hook.result.current.sampling).toBe(true);
    expect(hook.result.current.progress).toEqual(progress);
    expect(requests("monteCarloRun")).toHaveLength(1);
    expect(requests("monteCarloStop")).toHaveLength(0);
    act(() => hook.result.current.stop());
    expect(requests("monteCarloStop")[0]?.payload.runId).toBe(requests("monteCarloRun")[0]?.payload.runId);
    await act(async () => { finishSampling({ nTrials: records.length, seed: 1, trials: records }); });
    expect(hook.result.current.sampling).toBe(false);
    expect(hook.result.current.running).toBe(true);

    hook.unmount();
    progress = { i: 2, total: records.length };
    await vi.advanceTimersByTimeAsync(200);
    hook = mount();
    expect(hook.result.current.progress).toEqual(progress);
    expect(requests("monteCarloView")).toHaveLength(1);
    expect(requests("monteCarloStop")).toHaveLength(1);
    hook.unmount();
    await act(async () => { finishView(spread); });
    hook = mount();
    expect(hook.result.current.selectedView?.spread).toEqual(spread);
    expect(hook.result.current.running).toBe(false);
    expect(requests("monteCarloView")).toHaveLength(1);
  } finally {
    hook.unmount();
    releaseWindowCopy(copyId);
    delete host.electronAPI;
    vi.useRealTimers();
  }
});

it("keeps progress and completion from a stopped run out of its replacement", async () => {
  vi.useFakeTimers();
  const jobs = new Map<number, { id: string; resolve: (value: object) => void }>();
  const host = window as unknown as { electronAPI?: unknown };
  host.electronAPI = {
    analysisEvaluate(operation: string, input: { runId: string; options: { seed: number } }) {
      if (operation === "monteCarloRun") {
        return new Promise<object>(resolve => jobs.set(input.options.seed, { id: input.runId, resolve }));
      }
      const progress = input.runId === jobs.get(1)?.id ? { i: 16, total: 300 } : { i: 5, total: 300 };
      return Promise.resolve(operation === "monteCarloProgress" ? progress : true);
    },
  };
  const options = {
    design: { ...makeDefaultDesign("AR", "d"), frontLayers: design.frontLayers },
    params, evalMode: "front", char: "R", nTrials: 300, corridorSigma: 2,
    rmsAbsNm: 1, rmsRelPct: 0, rmsReN: 0, rmsImN: 0, distribution: "gaussian",
    perMaterial: false, keepOPT: false, seed: 1, runRef: { current: null },
    setRunning: vi.fn(), setProgress: vi.fn(), setResult: vi.fn(), setError: vi.fn(), setSeed: vi.fn(),
    noLayersMessage: "no layers",
  } satisfies Parameters<typeof executeRun>[0];
  try {
    const first = executeRun(options);
    await vi.advanceTimersByTimeAsync(0);
    (options.runRef as Parameters<typeof executeRun>[0]["runRef"]).current?.stop();
    const second = executeRun({ ...options, seed: 2 });
    await vi.advanceTimersByTimeAsync(200);
    expect(options.setProgress).not.toHaveBeenCalledWith({ i: 16, total: 300 });
    expect(options.setProgress).toHaveBeenLastCalledWith({ i: 5, total: 300 });

    jobs.get(2)!.resolve({ seed: 2, nTrials: 300 });
    await second;
    jobs.get(1)!.resolve({ seed: 1, nTrials: 16 });
    await first;
    expect(options.setResult).toHaveBeenCalledTimes(1);
    expect(options.setResult).toHaveBeenCalledWith(expect.objectContaining({
      seed: 2, nTrials: 300, snapshot: expect.objectContaining({ design: options.design, params }),
    }));
    expect(options.setRunning.mock.calls).toEqual([[true], [true], [false]]);
  } finally {
    delete host.electronAPI;
    vi.useRealTimers();
  }
});

it("switches side and view with the same trials and ignores an obsolete evaluation", async () => {
  vi.useFakeTimers();
  const host = window as unknown as { electronAPI?: unknown };
  const active = { ...makeDefaultDesign("AR", "view-run"), frontLayers: design.frontLayers, backLayers: [{ ...design.frontLayers[0]!, id: "b" }] };
  const calls: Call[] = [];
  let finishSampling: (value: object) => void = () => {};
  const finishViews: ((value: object) => void)[] = [];
  host.electronAPI = {
    analysisEvaluate(operation: string, payload: Record<string, unknown>) {
      calls.push({ operation, payload });
      if (operation === "monteCarloRun") return new Promise<object>(resolve => { finishSampling = resolve; });
      if (operation === "monteCarloView") return new Promise<object>(resolve => { finishViews.push(resolve); });
      return Promise.resolve(operation === "monteCarloStop" ? true : null);
    },
  };
  const { result, unmount } = renderHook(() => useErrorAnalysis({ design: active, evalMode: "back", noLayersMessage: "no layers" }));
  const records = [{ i: 1, dThkF: [1], dThkB: [-1] }];
  const spread = { x: [500], mean: [40], theory: [40], stdev: [0], envLower: [40], envUpper: [40], validCounts: [1] };
  const views = () => calls.filter(({ operation }) => operation === "monteCarloView");
  try {
    act(() => result.current.setParams({ spectrumSide: "total", threads: "2" }));
    await act(async () => {
      void result.current.handleRun();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(calls[0]?.payload.options).toMatchObject({ samplesOnly: true, retainAllSides: true, evalMode: "back", threads: 2 });
    await act(async () => { finishSampling({ nTrials: 1, seed: 1, trials: records }); });
    expect(views()[0]?.payload).toMatchObject({ records, options: { threads: 2 }, view: { kind: "spectrum", side: "total" } });

    act(() => result.current.setParams({ viewKind: "field", fieldSide: "back", fieldWavelength: 633, threads: "4" }));
    expect(views()[1]?.payload).toMatchObject({ records, options: { threads: 4 }, view: { kind: "field", side: "back", wavelengthNm: 633 } });
    expect(views()[1]?.payload.design).toBe(views()[0]?.payload.design);
    expect(calls).toContainEqual({ operation: "monteCarloStop", payload: { runId: views()[0]?.payload.runId } });
    await act(async () => { finishViews[0]?.(spread); });
    expect(result.current.selectedView).toBeUndefined();
    await act(async () => { finishViews[1]?.(spread); });
    expect(result.current.result?.viewResults?.map(entry => entry.view.kind)).toEqual(["field"]);

    act(() => result.current.setParams({ viewKind: "spectrum" }));
    expect(views()[2]?.payload).toMatchObject({ records, view: { kind: "spectrum", side: "total" } });
    await act(async () => { finishViews[2]?.(spread); });
    expect(result.current.selectedView?.view).toMatchObject({ kind: "spectrum", side: "total" });
    expect(calls.filter(({ operation }) => operation === "monteCarloRun")).toHaveLength(1);
    act(() => result.current.setParams({ viewKind: "field" }));
    expect(views()).toHaveLength(3);
    expect(result.current.selectedView?.view).toMatchObject({ kind: "field", side: "back" });
  } finally {
    unmount();
    errorAnalysisSession.reset(active);
    delete host.electronAPI;
    vi.useRealTimers();
  }
});

describe("loading trial thicknesses", () => {
  const first = { id: "a", material: "TiO2", thickness: 100 };
  const second = { id: "b", material: "SiO2", thickness: 40 };
  const nominal = { ...makeDefaultDesign("AR", "d"), frontLayers: [first, second] };

  it("reloads the same absolute thicknesses and matches reordered layers by ID", () => {
    const current = { ...nominal, frontLayers: [second, first] };
    const trial = { dThkF: [5, -50] };
    const patch = trialThicknessPatch(current, nominal, trial);
    expect(patch?.frontLayers).toEqual([{ ...second, thickness: 0 }, { ...first, thickness: 105 }]);
    expect(trialThicknessPatch({ ...current, ...patch }, nominal, trial)).toEqual({});
  });

  it("refuses changed layer identities and keeps separately varied symmetric faces", () => {
    const changed = { ...nominal, frontLayers: [{ ...first, material: "MgF2" }, second] };
    expect(trialThicknessPatch(changed, nominal, { dThkF: [1, 2] })).toBeNull();
    const symmetric = { ...nominal, surfaceMode: "symmetric", backLayers: [{ ...second, id: "b-b" }, { ...first, id: "b-a" }] };
    const patch = trialThicknessPatch(symmetric, symmetric, { dThkF: [1, 2], dThkB: [3, 4] });
    expect(patch?.surfaceMode).toBe("both_independent");
    expect(patch?.frontLayers?.map(layer => layer.thickness)).toEqual([101, 42]);
    expect(patch?.backLayers?.map(layer => layer.thickness)).toEqual([43, 104]);
  });
});
