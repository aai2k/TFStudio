import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMonteCarloRun } from "./monteCarloRun.js";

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

describe("startMonteCarloRun", () => {
  const calls: Call[] = [];
  let finish: (result: unknown) => void = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      analysisEvaluate: (operation: string, payload: Record<string, unknown>) => {
        calls.push({ operation, payload });
        if (operation === "monteCarloRun") return new Promise((resolve) => { finish = resolve; });
        if (operation === "monteCarloProgress") return Promise.resolve({ i: 4, total: 10 });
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
});
