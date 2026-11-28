import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { DEFAULTS, filterRequest, materialWithoutIndex, mergeCandidates, searchSignature } from "./model.js";
import { useFilterSetup } from "./useFilterBackend.js";
import { startFilterSearch } from "./filterSearchRun.js";
import { stopFilterSearch } from "./StepSearch.js";
import { buildFilterDesignObject } from "../../../../utils/filter/filterDesignBuild.js";
import { designMaterialIds } from "../../../../utils/materials/designMaterials.js";

type Call = { operation: string; payload: Record<string, unknown> };

const calls: Call[] = [];
let answers: Record<string, (payload: Record<string, unknown>) => unknown>;
let finishSearch: (result: unknown) => void = () => {};

beforeEach(() => {
  calls.length = 0;
  answers = {};
  (window as unknown as { electronAPI: unknown }).electronAPI = {
    analysisEvaluate: (operation: string, payload: Record<string, unknown>) => {
      calls.push({ operation, payload });
      if (operation === "filterSearchRun") return new Promise((resolve) => { finishSearch = resolve; });
      return Promise.resolve(answers[operation]?.(payload) ?? null);
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
});

describe("what the wizard asks the backend", () => {
  it("carries the four materials in the design of every request, and the working angle in its parameters", () => {
    const p = { ...DEFAULTS, oblique: true, aoi: 30, holdPassbandDeg: 5, pol: "s" };
    const request = filterRequest(p);
    expect(designMaterialIds(request.design).sort()).toEqual(
      ["builtin:Air", "builtin:BK7", "builtin:Nb2O5", "builtin:SiO2"].sort(),
    );
    expect(request.params).toMatchObject({ matH: "builtin:Nb2O5", aoi: 30, heldAoi: 35, pol: "s", passHalf_nm: 1.5 });
    expect(filterRequest({ ...p, oblique: false }).params).toMatchObject({ aoi: 0, heldAoi: 5 });
  });

  it("names the material that has no index in the wizard's own fields", () => {
    expect(materialWithoutIndex(DEFAULTS, { withoutIndex: "substrate" })).toBe("builtin:BK7");
    expect(materialWithoutIndex(DEFAULTS, { withoutIndex: null })).toBeNull();
    expect(materialWithoutIndex(DEFAULTS, null)).toBeNull();
  });

  it("asks for the setup again when the specification changes, not when only the name does", async () => {
    answers.filterSetup = () => ({ lossless: true });
    const { result, rerender } = renderHook(({ p }) => useFilterSetup(p), { initialProps: { p: DEFAULTS } });
    await act(async () => {});
    expect(result.current).toEqual({ lossless: true });
    expect(calls.filter((c) => c.operation === "filterSetup")).toHaveLength(1);

    rerender({ p: { ...DEFAULTS, name: "Another name" } });
    await act(async () => {});
    expect(calls.filter((c) => c.operation === "filterSetup")).toHaveLength(1);

    rerender({ p: { ...DEFAULTS, lambda0_nm: 1550 } });
    await act(async () => {});
    const asked = calls.filter((c) => c.operation === "filterSetup");
    expect(asked).toHaveLength(2);
    expect((asked[1]!.payload.params as { lambda0_nm: number }).lambda0_nm).toBe(1550);
  });
});

describe("the candidate history", () => {
  const candidate = (mirrors: number[], mf: number) => ({ mirrors, spacers: [1, 1], mf });

  it("keeps each structure once and sorts on the merit", () => {
    const history = [candidate([9, 17, 9], 0.2)];
    const merged = mergeCandidates(history, [candidate([9, 17, 9], 0.1), candidate([8, 15, 8], 0.05)]);
    expect(merged.map((c: { mf: number }) => c.mf)).toEqual([0.05, 0.2]);
  });

  it("belongs to one filter: the signature changes with the specification, not with the name", () => {
    const seed = [9, 19, 19, 19, 9];
    const base = searchSignature(DEFAULTS, 4, seed, 1);
    expect(searchSignature({ ...DEFAULTS, name: "x" }, 4, seed, 1)).toBe(base);
    expect(searchSignature({ ...DEFAULTS, passHalf_nm: 2 }, 4, seed, 1)).not.toBe(base);
    expect(searchSignature(DEFAULTS, 4, [8, 17, 17, 17, 8], 1)).not.toBe(base);
    expect(searchSignature({ ...DEFAULTS, incidentMedium: "builtin:H2O" }, 4, seed, 1)).toBe(base);
    expect(searchSignature({ ...DEFAULTS, oblique: true, aoi: 20, incidentMedium: "builtin:H2O" }, 4, seed, 1))
      .not.toBe(searchSignature({ ...DEFAULTS, oblique: true, aoi: 20 }, 4, seed, 1));
  });
});

describe("the integer search of step 5", () => {
  const request = { design: {}, params: {} };
  const settings = { cavities: 4, seedMirror: 9, seedSpacer: 1, restarts: 3, rngSeed: 7 };

  it("asks for the run under an id, reports what the backend has found, and resolves with the result", async () => {
    vi.useFakeTimers();
    answers.filterSearchProgress = () => ({ candidates: [{ mf: 1 }], iteration: 2 });
    const heard: unknown[] = [];
    const run = startFilterSearch(request, settings, (progress: unknown) => heard.push(progress));
    const started = calls.find((c) => c.operation === "filterSearchRun")!;
    expect(started.payload.runId).toEqual(expect.stringMatching(/^filter-/));
    expect(started.payload.search).toMatchObject(settings);

    await vi.advanceTimersByTimeAsync(400);
    expect(calls.some((c) => c.operation === "filterSearchProgress" && c.payload.runId === started.payload.runId)).toBe(true);
    expect(heard).toContainEqual({ candidates: [{ mf: 1 }], iteration: 2 });

    finishSearch({ candidates: [{ mf: 1 }], iteration: 3 });
    await expect(run.done).resolves.toEqual({ candidates: [{ mf: 1 }], iteration: 3 });
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(400);
    expect(calls.length).toBe(before);
  });

  it("stops the run by its id", () => {
    const run = startFilterSearch(request, settings);
    const id = calls.find((c) => c.operation === "filterSearchRun")!.payload.runId;
    run.stop();
    expect(calls.some((c) => c.operation === "filterSearchStop" && c.payload.runId === id)).toBe(true);
  });

  it("clears its running text on Stop, and leaves a finished search's count", () => {
    const state = { status: "12 candidates", running: true, stopped: false };
    const searchRef = { current: { stop: () => { state.stopped = true; } } as { stop: () => void } | null };
    const ctx = {
      searchRef,
      setRunning: (v: boolean) => { state.running = v; },
      setStatus: (v: string) => { state.status = v; },
    };
    stopFilterSearch(ctx);
    expect(state).toEqual({ status: "", running: false, stopped: true });
    expect(searchRef.current).toBeNull();

    state.status = "Done: 12 candidates";
    stopFilterSearch(ctx);
    expect(state.status).toBe("Done: 12 candidates");
  });
});

describe("the finished design", () => {
  it("lays the backend's layers into a design file with the operands of the specification", async () => {
    answers.filterBuild = () => ({
      layers: [{ tag: "H", d: 70.5 }, { tag: "L", d: 100.25 }],
      arLayers: [],
      referenceNm: 612.5,
      residualR: 0,
    });
    const design = await buildFilterDesignObject({
      name: "Narrow", matH: "builtin:Nb2O5", matL: "builtin:SiO2", substrateMaterial: "builtin:BK7",
      incidentMedium: "builtin:Air", exitMedium: "builtin:Air", lambda0_nm: 600,
      candidate: { mirrors: [9, 17, 9], spacers: [1, 1] }, arMode: "vcoat",
      halfPass: 1.5, halfStop: 4.5, aoi: 45, pol: "s", passLevel: 89.13, stopLevel: 0.1,
    });
    const asked = calls.find((c) => c.operation === "filterBuild")!.payload;
    expect(asked).toMatchObject({ mirrors: [9, 17, 9], spacers: [1, 1], arMode: "vcoat" });
    expect(asked.params).toMatchObject({ aoi: 45, heldAoi: 45, passHalf_nm: 1.5, stopHalf_nm: 4.5 });

    expect(design.frontLayers.map((l: { material: string; thickness: number }) => [l.material, l.thickness])).toEqual([
      ["builtin:Nb2O5", 70.5], ["builtin:SiO2", 100.25],
    ]);
    expect(design.referenceWavelength).toBe(612.5);
    expect(design.surfaceMode).toBe("front_only");
    expect(design.meritOperands.map((o: { type: string }) => o.type)).toEqual(["DMFS", "TGT", "TGT", "TGT", "MNT", "MXT"]);
    expect(design.notes).toContain("2-cavity");
    expect(design.filterRecipe).toMatchObject({ reference_nm: 612.5, mirrors: [9, 17, 9] });
  });

  it("is refused with the backend's reason", async () => {
    (window as unknown as { electronAPI: { analysisEvaluate: unknown } }).electronAPI.analysisEvaluate = () =>
      Promise.reject(new Error("no index"));
    await expect(buildFilterDesignObject({
      matH: "a", matL: "b", substrateMaterial: "c", incidentMedium: "d", lambda0_nm: 600,
      candidate: { mirrors: [1, 1], spacers: [1] }, halfPass: 1, halfStop: 3,
    })).rejects.toThrow("no index");
  });
});
