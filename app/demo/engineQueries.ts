import { createEngineWorker, engineModule, type EngineReply, type Job } from "./engine.js";

type Query = Exclude<Job, { kind: "run" }>;
type Reply = { resolve: (value: unknown) => void; reject: (error: Error) => void };
const pending = new Map<number, Reply>();
let worker: Worker | undefined;
let sequence = 0;

function failed(message: string) {
  worker?.terminate();
  worker = undefined;
  for (const reply of pending.values()) reply.reject(new Error(message));
  pending.clear();
}

function openedWorker() {
  if (worker) return worker;
  worker = createEngineWorker();
  worker.onerror = ({ message }) => failed(message || "The analysis worker could not start.");
  worker.onmessageerror = () => failed("The analysis worker returned unreadable data.");
  worker.onmessage = ({ data }: MessageEvent<EngineReply>) => {
    if (data.ticket === undefined || "report" in data) return;
    const reply = pending.get(data.ticket);
    if (!reply) return;
    pending.delete(data.ticket);
    if ("error" in data) reply.reject(new Error(data.error));
    else reply.resolve(data.result);
  };
  return worker;
}

// A map can ask for tens of spectra together. Keep one initialized engine for
// these queries. Cancellable runs get their own workers and stay independent.
export async function queryEngine(job: Query) {
  const module = await engineModule();
  const active = openedWorker();
  return new Promise<unknown>((resolve, reject) => {
    const ticket = sequence++;
    pending.set(ticket, { resolve, reject });
    try {
      active.postMessage({ ...job, module, cancellation: null, ticket });
    } catch (error) {
      pending.delete(ticket);
      reject(error);
    }
  });
}
