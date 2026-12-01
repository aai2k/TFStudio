import { startEngine } from "./engine.js";
import { queryEngine } from "./engineQueries.js";

const analyzedJobs = /^(edgeSearch|filterSearch|monitoring|monteCarlo|plotPoints|pulseAnalysis)(Run|Progress|Stop)$/;
const runs = new Map<string, ReturnType<typeof startEngine> & { progress: () => unknown }>();

export async function evaluateAnalysis(operation: string, payload: unknown) {
  const match = analyzedJobs.exec(operation);
  if (!match) return queryEngine({ kind: "analysis", operation, payload });
  const id = (payload as { runId?: unknown } | null)?.runId;
  if (typeof id !== "string" || !id) throw new Error("The payload has no run ID.");
  const key = match[1] + ":" + id;
  const active = runs.get(key);
  if (match[2] === "Progress") return active?.progress() ?? null;
  if (match[2] === "Stop") {
    active?.stop();
    return Boolean(active);
  }
  if (active) throw new Error("A job with that ID is already running.");
  return runAnalysis(match[1]!, key, operation, payload);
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
