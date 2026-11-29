import engineUrl from "./generated/tf_app_lib_bg.wasm?url";

export type Job =
  | { kind: "analysis"; operation: string; payload: unknown }
  | { kind: "merit"; payload: unknown }
  | { kind: "run"; operation: string; id: number; payload: unknown };

export type EngineRequest = Job & {
  module: WebAssembly.Module;
  cancellation: Int32Array<SharedArrayBuffer> | null;
  ticket?: number;
};
export type EngineReply = ({ result: unknown } | { error: string } | { report: unknown }) & { ticket?: number };

let compiled: Promise<WebAssembly.Module> | undefined;

export function engineModule() {
  compiled ??= WebAssembly.compileStreaming(fetch(engineUrl)).catch(error => {
    compiled = undefined;
    throw error;
  });
  return compiled;
}

export function createEngineWorker() {
  return new Worker(new URL("./engineWorker.ts", import.meta.url), { type: "module" });
}

export function startEngine(job: Job, report: (message: unknown) => void = () => {}) {
  const worker = createEngineWorker();
  const cancellation = globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined"
    ? new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
    : null;
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  let closed = false;
  function close(answer: () => void) {
    if (closed) return;
    closed = true;
    worker.terminate();
    answer();
  }

  worker.onmessage = ({ data }: MessageEvent<EngineReply>) => {
    if ("report" in data) report(data.report);
    else if ("error" in data) close(() => reject(new Error(data.error)));
    else close(() => resolve(data.result));
  };
  worker.onerror = ({ message }) => close(() => reject(new Error(message || "The analysis worker could not start.")));
  worker.onmessageerror = () => close(() => reject(new Error("The analysis worker returned unreadable data.")));
  void engineModule().then(module => {
    if (!closed) worker.postMessage({ ...job, module, cancellation } satisfies EngineRequest);
  }).catch(error => close(() => reject(error)));

  return {
    promise,
    stop() {
      if (cancellation) Atomics.store(cancellation, 0, 1);
      else close(() => resolve({ stopped: true }));
    },
  };
}
