import { startEngine } from "./engine.js";
import { queryEngine } from "./engineQueries.js";

const channels: Record<string, string> = {
  start_refinement: "refinement",
  start_needle: "synthesis",
  start_gradual: "synthesis",
  start_structural: "synthesis",
  start_deep: "synthesis",
  start_characterization: "characterization",
  start_benchmark: "benchmark",
};

type Listener = (event: { payload: unknown }) => void;
const listeners = new Map<string, Set<Listener>>();
const active = new Map<number, ReturnType<typeof startEngine> & { channel: string }>();
let nextRun = 1;

export async function listen<T>(name: string, listener: (event: { payload: T }) => void) {
  const group = listeners.get(name) ?? new Set<Listener>();
  const callback = listener as Listener;
  group.add(callback);
  listeners.set(name, group);
  return () => {
    group.delete(callback);
    if (group.size === 0) listeners.delete(name);
  };
}

function notify(channel: string, payload: unknown) {
  for (const listener of listeners.get(channel) ?? []) listener({ payload });
}

function startRun(operation: string, channel: string, payload: unknown) {
  const id = nextRun++;
  const worker = startEngine({ kind: "run", id, operation, payload }, message => notify(channel, message));
  active.set(id, { ...worker, channel });
  const stopped = (answer: unknown) => {
    if ((answer as { stopped?: boolean } | null)?.stopped) {
      notify(channel, { kind: "finished", run: id, end: "stopped", completed: false, error: null });
    }
  };
  void worker.promise.then(stopped, error => {
    notify(channel, { kind: "finished", run: id, end: "failed", completed: false, error: String(error) });
  }).finally(() => active.delete(id));
  return id;
}

export async function invoke<T>(command: string, args: { request?: unknown; run?: number } = {}): Promise<T> {
  const channel = channels[command];
  if (channel) return startRun(command, channel, args.request) as T;
  if (command === "merit_values") return queryEngine({ kind: "merit", payload: args.request }) as Promise<T>;
  if (command.startsWith("stop_") && args.run !== undefined) {
    const run = active.get(args.run);
    if (run?.channel === command.slice(5)) {
      run.stop();
      return true as T;
    }
    return false as T;
  }
  throw new Error(command + " is available in the desktop app.");
}
