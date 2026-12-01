import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { evaluateCancellableAnalysis, useAnalysisEvaluation } from "./useAnalysisEvaluation.js";

type Answer = { resolve: (value: unknown) => void; reject: (error: unknown) => void };
type Props = { operation: string; payload: object };

describe("a display evaluation while its design changes", () => {
  let answers: Answer[];

  beforeEach(() => {
    answers = [];
    const analysisEvaluate = () => new Promise((resolve, reject) => answers.push({ resolve, reject }));
    (window as unknown as { electronAPI: object }).electronAPI = { analysisEvaluate };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    delete (window as unknown as { electronAPI?: object }).electronAPI;
    vi.restoreAllMocks();
  });

  const answer = (index: number) => answers[index]!;

  const render = (first: object) =>
    renderHook(({ operation, payload }: Props) => useAnalysisEvaluation(true, operation, payload), {
      initialProps: { operation: "opticalSpectra", payload: first },
    });

  it("is busy with nothing to show before the first answer", () => {
    const { result } = render({ step: 1 });
    expect(result.current).toMatchObject({ data: null, busy: true });
  });

  it("keeps the last answer on screen, not busy, while the next one is computed", async () => {
    const first = { step: 1 };
    const { result, rerender } = render(first);
    await act(async () => answer(0).resolve("curve 1"));
    expect(result.current).toMatchObject({ data: "curve 1", busy: false });

    rerender({ operation: "opticalSpectra", payload: { step: 2 } });
    expect(result.current).toMatchObject({ data: "curve 1", busy: false });
    expect(result.current.payload).toBe(first);

    await act(async () => answer(1).resolve("curve 2"));
    expect(result.current).toMatchObject({ data: "curve 2", busy: false });
  });

  it("drops the answer to a payload that was replaced", async () => {
    const { result, rerender } = render({ step: 1 });
    rerender({ operation: "opticalSpectra", payload: { step: 2 } });
    await act(async () => answer(0).resolve("curve 1"));
    expect(result.current).toMatchObject({ data: null, busy: true });
    await act(async () => answer(1).resolve("curve 2"));
    expect(result.current).toMatchObject({ data: "curve 2", busy: false });
  });

  it("does not show the answer of another operation", async () => {
    const { result, rerender } = render({ step: 1 });
    await act(async () => answer(0).resolve("curve 1"));
    rerender({ operation: "colorReports", payload: { step: 1 } });
    expect(result.current).toMatchObject({ data: null, busy: true });
  });

  it("does not keep a failure on screen while the next answer is computed", async () => {
    const { result, rerender } = render({ step: 1 });
    await act(async () => answer(0).reject(new Error("no")));
    expect(result.current).toMatchObject({ data: null, error: "ANALYSIS_EVALUATION_FAILED" });
    rerender({ operation: "opticalSpectra", payload: { step: 2 } });
    expect(result.current).toMatchObject({ data: null, error: null, busy: true });
  });
});

it("retries Stop while the job registers and ignores the stopped answer", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  let finish!: (value: unknown) => void;
  let stops = 0;
  const analysisEvaluate = vi.fn((operation: string, _payload: { runId: string }) => {
    if (operation === "plotPointsStop") return Promise.resolve(++stops > 1);
    return new Promise(resolve => { finish = resolve; });
  });
  (window as unknown as { electronAPI: object }).electronAPI = { analysisEvaluate };
  try {
    const result = evaluateCancellableAnalysis("plotPoints", {}, controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await vi.advanceTimersByTimeAsync(100);
    const runId = analysisEvaluate.mock.calls[0]![1].runId;
    expect(analysisEvaluate.mock.calls).toEqual([
      ["plotPointsRun", { runId }], ["plotPointsStop", { runId }], ["plotPointsStop", { runId }],
    ]);
    finish({ stopped: true });
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    delete (window as unknown as { electronAPI?: object }).electronAPI;
    vi.useRealTimers();
  }
});
