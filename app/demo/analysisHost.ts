import { startEngine } from "./engine.js";
import { queryEngine } from "./engineQueries.js";

const analyzedJobs = /^(edgeSearch|filterSearch|monitoring|monteCarlo|plotPoints|pulseAnalysis)(Run|Progress|Stop)$/;
const runs = new Map<string, ReturnType<typeof startEngine> & { progress: () => unknown }>();

export async function evaluateAnalysis(operation: string, payload: unknown) {
  const match = analyzedJobs.exec(operation);
  const id = (payload as { runId?: unknown } | null)?.runId;
  const hasRunId = typeof id === "string" && id.length > 0;
  const group = operation === "monteCarloView" && hasRunId ? "monteCarlo" : match?.[1];
  if (!group) return queryEngine({ kind: "analysis", operation, payload });
  if (!hasRunId) throw new Error("The payload has no run ID.");
  const key = group + ":" + id;
  const active = runs.get(key);
  if (match?.[2] === "Progress") return active?.progress() ?? null;
  if (match?.[2] === "Stop") {
    active?.stop();
    return Boolean(active);
  }
  if (active) throw new Error("A job with that ID is already running.");
  return runAnalysis(group, key, operation, payload);
}

async function runAnalysis(group: string, key: string, operation: string, payload: unknown) {
  let progress: unknown = null;
  const run = startEngine({ kind: "analysis", operation, payload }, message => { progress = message; });
  runs.set(key, { ...run, progress: () => progress });
  try {
    const answer = await run.promise;
    if (!(answer as { stopped?: boolean } | null)?.stopped) return answer;
    if (group === "monteCarlo") return null;
    if (group === "filterSearch") return progress ?? { candidates: [], iteration: 0 };
    return answer;
  } finally {
    runs.delete(key);
  }
}
