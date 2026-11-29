/// <reference lib="webworker" />

import init, { analyze, merit_values, run } from "./generated/tf_app_lib.js";
import type { EngineRequest, EngineReply } from "./engine.js";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let ready: Promise<unknown> | undefined;

scope.onmessage = async ({ data }: MessageEvent<EngineRequest>) => {
  const send = (message: EngineReply) => scope.postMessage({ ...message, ticket: data.ticket });
  try {
    ready ??= init({ module_or_path: data.module });
    await ready;
    const payload = JSON.stringify(data.payload ?? null);
    const report = (json: string) => {
      if (json !== "null") send({ report: JSON.parse(json) });
      return data.cancellation !== null && Atomics.load(data.cancellation, 0) !== 0;
    };
    if (data.kind === "run") {
      run(data.operation, data.id, payload, report);
      send({ result: null });
      return;
    }
    const answer = data.kind === "merit"
      ? merit_values(payload)
      : analyze(data.operation, payload, report);
    send({ result: JSON.parse(answer) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
};
