import { beforeEach, describe, expect, it, vi } from "vitest";
import { BENCH_CASES, buildJobs, runJob } from "./optimizerBenchmark.js";
import { getMaterial } from "../materials/materialDatabase.js";

type Handler = (event: object) => void;

const backend = vi.hoisted(() => ({
  handlers: [] as Handler[],
  started: [] as Record<string, unknown>[],
  stopped: [] as number[],
  merits: [] as Record<string, unknown>[],
  // Messages the run sends before its number comes back.
  early: [] as object[],
}));

vi.mock("../../backend/index.ts", () => ({
  onBenchmark: async (handler: Handler) => {
    backend.handlers.push(handler);
    return () => backend.handlers.splice(backend.handlers.indexOf(handler), 1);
  },
  startBenchmark: async (request: Record<string, unknown>) => {
    backend.started.push(request);
    for (const event of backend.early) backend.handlers.forEach((handler) => handler(event));
    return 3;
  },
  stopBenchmark: async (run: number) => {
    backend.stopped.push(run);
    return true;
  },
  meritValues: async (request: Record<string, unknown>) => {
    backend.merits.push(request);
    return { rows: [], mf: 0.25, omf: 0.125 };
  },
}));

const send = (event: object) => backend.handlers.forEach((handler) => handler(event));
const layer = (material: string, thicknessNm: number, i: number) => ({ id: `n${i}`, material, thicknessNm, locked: false });

// The job of `kind` on case `caseId`, as the window builds it.
function jobOf(kind: string, caseId: string, mnt: number | null = null) {
  const jobs = buildJobs({
    cases: [caseId], refineLocal: false, refineGlobal: false, needle: true, ge: true, seed: true,
    dMins: [1], mnts: [mnt], synthCfg: { budgetMs: 5000 },
  });
  return jobs.find((job: { kind: string }) => job.kind === kind)!;
}

describe("a synthesis cell of the benchmark", () => {
  beforeEach(() => {
    backend.handlers.length = 0;
    backend.started.length = 0;
    backend.stopped.length = 0;
    backend.merits.length = 0;
    backend.early = [];
  });

  it("runs Needle from the thick seed on the case's rows, and reads its best design", async () => {
    backend.early = [{ kind: "best", run: 3, merit: 0.5, layers: 3, steps: 0, elapsedMs: 4 }];
    const ticks: object[] = [];
    const done = runJob(jobOf("needle", "bbar", 40), getMaterial, { onTick: (tick: object) => ticks.push(tick) });
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    const request = backend.started[0]!;
    const thick = BENCH_CASES.find((c) => c.id === "bbar")?.thick();
    expect(thick).toBeDefined();
    expect(request).toMatchObject({
      kind: "needle", pool: ["TiO2", "SiO2"], minThicknessNm: 1, engine: "dls", refineIterations: 40,
      budgetMs: 5000, maxLayers: 45, maxSteps: 220, consolidate: false,
    });
    expect((request.design as { frontLayers: object[] }).frontLayers).toMatchObject(thick!.frontLayers);
    // Needle leaves the minimum-thickness row out.
    expect((request.operands as { type: string }[]).map((op) => op.type)).toEqual(["TGT"]);
    await Promise.resolve();
    send({ kind: "best", run: 9, merit: 0.1, layers: 9, steps: 1, elapsedMs: 5 });
    send({
      kind: "finished", run: 3, end: "done", merit: 0.2, steps: 4, elapsedMs: 80, error: null,
      frontLayers: [layer("SiO2", 3000, 0), layer("TiO2", 30, 1), layer("SiO2", 2900, 2)],
    });
    const result = await done;
    expect(ticks).toEqual([{ phase: "needle", mf: 0.5, layers: 3, steps: 0, elapsed: 4 }]);
    expect(result).toMatchObject({ mf: 0.125, layers: 3, ms: 80, minThk: 30, mnt: 40 });
    expect(result.design!.frontLayers!.map(l => l.thickness)).toEqual([3000, 30, 2900]);
    expect((backend.merits[0]!.operands as object[])).toHaveLength(1);
    expect(backend.handlers).toHaveLength(0);
  });

  it("runs Gradual Evolution with the minimum-thickness row and raises its floor to it", async () => {
    const done = runJob(jobOf("ge", "shortpass", 40), getMaterial);
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    const request = backend.started[0]!;
    expect(request).toMatchObject({ kind: "ge", minThicknessNm: 40 });
    expect((request.operands as { type: string }[]).map((op) => op.type)).toEqual(["TGT", "TGT", "MNT"]);
    await Promise.resolve();
    send({ kind: "finished", run: 3, end: "done", merit: 0.3, steps: 2, elapsedMs: 9, error: null, frontLayers: [layer("TiO2", 50, 0)] });
    expect((await done).layers).toBe(1);
  });

  it("ranks the quarter- and half-wave seeds of the pool on the backend", async () => {
    const done = runJob(jobOf("seed", "bbar"), getMaterial);
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    const request = backend.started[0]!;
    expect(request).toMatchObject({ kind: "seed", refineIterations: 200 });
    const seeds = request.seeds as { frontLayers: { material: string }[]; referenceWavelength: number }[];
    expect(seeds.length).toBeGreaterThan(1);
    expect(seeds.every((seed) => seed.referenceWavelength === 550)).toBe(true);
    await Promise.resolve();
    send({ kind: "finished", run: 3, end: "done", merit: 0.03, steps: 0, elapsedMs: 9, error: null, frontLayers: [layer("SiO2", 94, 0)] });
    const result = await done;
    expect(result.design).toMatchObject({ referenceWavelength: 550, frontLayers: [{ material: "SiO2", thickness: 94 }] });
  });

  it("stops its run when the signal aborts, and fails with the run's reason", async () => {
    const controller = new AbortController();
    const done = runJob(jobOf("ge", "bbar"), getMaterial, { signal: controller.signal });
    await vi.waitFor(() => expect(backend.started).toHaveLength(1));
    await Promise.resolve();
    controller.abort();
    expect(backend.stopped).toEqual([3]);
    send({ kind: "finished", run: 3, end: "stopped", merit: null, frontLayers: null, steps: 0, elapsedMs: 0, error: null });
    await expect(done).rejects.toThrow("stopped");

    const failed = runJob(jobOf("needle", "bbar"), getMaterial);
    await vi.waitFor(() => expect(backend.started).toHaveLength(2));
    await Promise.resolve();
    send({ kind: "finished", run: 3, end: "failed", merit: null, frontLayers: null, steps: 0, elapsedMs: 0, error: "no TiO2" });
    await expect(failed).rejects.toThrow("no TiO2");
  });
});
