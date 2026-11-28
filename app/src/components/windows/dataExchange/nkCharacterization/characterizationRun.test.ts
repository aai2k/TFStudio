import { beforeEach, describe, expect, it, vi } from "vitest";
import { startCharacterization, stopCharacterization } from "./characterizationRun.js";
import type { Handle } from "./characterizationRun.js";

type Handler = (event: object) => void;

const backend = vi.hoisted(() => ({
  handlers: [] as Handler[],
  started: [] as Record<string, unknown>[],
  stopped: [] as number[],
  // Messages the run sends before its number comes back.
  early: [] as object[],
}));

vi.mock("../../../../backend/index.ts", () => ({
  onCharacterization: async (handler: Handler) => {
    backend.handlers.push(handler);
    return () => backend.handlers.splice(backend.handlers.indexOf(handler), 1);
  },
  startCharacterization: async (request: Record<string, unknown>) => {
    backend.started.push(request);
    for (const event of backend.early) backend.handlers.forEach((handler) => handler(event));
    return 7;
  },
  stopCharacterization: async (run: number) => {
    backend.stopped.push(run);
    return true;
  },
}));

const send = (event: object) => backend.handlers.forEach((handler) => handler(event));

const lambdas = Array.from({ length: 10 }, (_, i) => 400 + 40 * i);
const curve = (quantity: string) => ({
  id: quantity, name: quantity, quantity, x: lambdas, y: lambdas.map(() => 0.5),
  xUnit: "nm", yWasPercent: false, aoi: 0, pol: "avg",
});
const design = {
  id: "witness", name: "witness", incidentMedium: "Air", exitMedium: "Air",
  substrate: { material: "BK7", thickness: 1 }, surfaceMode: "front_only", mfEvalMode: "side",
  frontLayers: [], backLayers: [], measuredCurves: [curve("T"), curve("R")],
};
const settings = {
  measurementMode: "photometry", transmittanceId: "T", reflectanceId: "R",
  indexModel: "cauchy", thicknessNm: "120", fixThickness: false,
};

function context(over: object = {}) {
  const workerRef: { current: Handle | null } = { current: null };
  const setRunning = vi.fn();
  return {
    design, settings, signature: "sig", workerRef, setRunning,
    patchRunState: vi.fn(), setProgress: vi.fn(), setStartedAt: vi.fn(),
    stop: () => stopCharacterization(workerRef, setRunning),
    ...over,
  };
}

describe("a characterization run", () => {
  beforeEach(() => {
    backend.handlers.length = 0;
    backend.started.length = 0;
    backend.stopped.length = 0;
    backend.early = [];
  });

  it("sends the curves and the witness by its materials, and reports what its run says", async () => {
    backend.early = [{ kind: "progress", run: 7, stage: "scan", done: null, total: 25 }];
    const ctx = context();
    startCharacterization(ctx);
    await vi.waitFor(() => expect(ctx.setProgress).toHaveBeenCalledWith({ stage: "scan", total: 25 }));
    const request = backend.started[0]!;
    expect(request.sample).toEqual({
      incident: "Air", substrate: "BK7", exit: "Air", substrateThicknessMm: 1, geometry: "slab",
    });
    expect(request).toMatchObject({ indexModel: "cauchy", thicknessNm: 120, fixThickness: false, rangeNm: null });
    expect((request.channels as { quantity: string }[]).map((c) => c.quantity)).toEqual(["T", "R"]);
    expect((request.design as { id: string }).id).toBe("witness");

    send({ kind: "progress", run: 8, stage: "final", done: null, total: null });
    send({ kind: "progress", run: 7, stage: "ranking", done: 2, total: 5 });
    expect(ctx.setProgress).toHaveBeenLastCalledWith({ stage: "ranking", done: 2, total: 5 });
    send({ kind: "finished", run: 7, end: "done", result: { thicknessNm: 118.5 }, error: null });
    expect(ctx.patchRunState).toHaveBeenCalledWith({
      result: { thicknessNm: 118.5, measurementMode: "photometry" }, ranWith: "sig",
    });
    expect(ctx.setRunning).toHaveBeenLastCalledWith(false);
    expect(backend.handlers).toHaveLength(0);
  });

  it("stops its run, and says nothing the run sends after", async () => {
    const ctx = context();
    startCharacterization(ctx);
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    await Promise.resolve();
    stopCharacterization(ctx.workerRef, ctx.setRunning);
    expect(backend.stopped).toEqual([7]);
    send({ kind: "finished", run: 7, end: "done", result: { thicknessNm: 1 }, error: null });
    expect(ctx.patchRunState).not.toHaveBeenCalled();
    expect(ctx.setRunning).toHaveBeenLastCalledWith(false);
  });

  it("reports a failed run, and a request the settings cannot make without a run", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = context();
    startCharacterization(ctx);
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    await Promise.resolve();
    send({ kind: "finished", run: 7, end: "failed", result: null, error: "no BK7" });
    expect(ctx.patchRunState).toHaveBeenCalledWith({ result: { error: "failed", message: "no BK7" }, ranWith: "sig" });

    const none = context({ settings: { ...settings, transmittanceId: "", reflectanceId: "" }, design: { ...design, measuredCurves: [] } });
    startCharacterization(none);
    expect(none.patchRunState).toHaveBeenCalledWith({ result: { error: "noCurves" }, ranWith: "sig" });
    expect(backend.started).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
