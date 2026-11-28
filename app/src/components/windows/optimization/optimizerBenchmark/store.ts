import { buildJobs, runJob as runBenchJob } from '../../../../utils/benchmark/optimizerBenchmark.js';
import { getMaterial } from '../../../../utils/materials/materialDatabase.js';
import { getThreadCount } from '../../../../utils/synthesis/synthesisConfig.js';
import type { Job, CaseRow } from './caseRowModel.js';
import type { SavedLayer } from '../../../../utils/io/newDesign.js';
export type BenchmarkDesign = { incidentMedium?: string; exitMedium?: string; substrate?: { material: string; thickness: number };
    surfaceMode?: string; mfEvalMode?: string; frontLayers?: SavedLayer[] | null; backLayers?: SavedLayer[] | null };
export type Result = Omit<CaseRow, 'job' | 'design'> & { mnt?: number | null; design?: BenchmarkDesign | null };
type Pool = { controller: AbortController; next: number };
type Store = { pool: Pool | null; jobs: Job[]; results: Map<string, Result>; doneN: number; running: boolean;
    startTime: number; elapsed: number; caseIds: string[]; listeners: Set<() => void> };

export function poolSize() {
    return getThreadCount();   // global Threads setting (synthesisConfig)
}

// ── module-level run store (survives tab switches; run continues if you leave) ────
const LS_KEY = 'tfbench_lastRun_v1';
export const STORE: Store = {
    pool: null, jobs: [], results: new Map(), doneN: 0,
    running: false, startTime: 0, elapsed: 0, caseIds: [],
    listeners: new Set(),
};
export const emit = () => { for (const l of STORE.listeners) { try { l(); } catch (_) {} } };

// Trim a design to just what a preview needs (keeps the snapshot small).
const trimDesign = (d?: BenchmarkDesign | null) => d ? {
    incidentMedium: d.incidentMedium, exitMedium: d.exitMedium, substrate: d.substrate,
    surfaceMode: d.surfaceMode, mfEvalMode: d.mfEvalMode,
    frontLayers: d.frontLayers, backLayers: d.backLayers,
} : null;

function persistSnapshot() {
    try {
        const results = [...STORE.results].map(([k, v]) => [k, { mf: v.mf, layers: v.layers, ms: v.ms, err: v.err, minThk: v.minThk, mnt: v.mnt, design: trimDesign(v.design) }]);
        localStorage.setItem(LS_KEY, JSON.stringify({
            jobs: STORE.jobs, results, doneN: STORE.doneN, elapsed: STORE.elapsed,
            caseIds: STORE.caseIds, ts: Date.now(),
        }));
    } catch (_) { /* quota / serialization — non-fatal, results stay in memory */ }
}
(function hydrate() {
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return;
        const s = JSON.parse(raw);
        STORE.jobs = s.jobs || [];
        STORE.results = new Map((s.results || []).map(([k, v]: [string, Result]) => [k, v]));
        STORE.doneN = s.doneN || 0;
        STORE.elapsed = s.elapsed || 0;
        STORE.caseIds = s.caseIds || [];
    } catch (_) {}
})();

// A run's jobs go to the backend `poolSize()` at a time. `STORE.pool` is the
// run's token: a job of a run that was stopped or cleared records nothing.
function makePool() {
    return { controller: new AbortController(), next: 0 };
}

// Runs one job, streaming live ticks into STORE and recording the final
// result (or error) when it settles. `counter` is a shared { done } box so
// every job in the run updates the same tally.
async function runJob(pool: Pool, job: Job, counter: { done: number }) {
    const onTick = (tick: NonNullable<Result['live']>) => {
        if (STORE.pool !== pool) return;
        STORE.results.set(job.id, { ...(STORE.results.get(job.id) || {}), live: tick });
        emit();
    };
    try {
        const res = await runBenchJob(job, getMaterial, { onTick, signal: pool.controller.signal });
        if (STORE.pool !== pool) return;
        counter.done++; STORE.results.set(job.id, { ...res, live: null });
        STORE.doneN = counter.done; STORE.elapsed = (performance.now() - STORE.startTime) / 1000; emit();
    } catch (e) {
        if (STORE.pool !== pool) return;
        counter.done++; STORE.results.set(job.id, { err: (e as { message: string }).message }); STORE.doneN = counter.done; emit();
    }
}

// One lane of the pool: takes the next job until none is left or the run ends.
async function lane(pool: Pool, counter: { done: number }) {
    while (STORE.pool === pool && pool.next < STORE.jobs.length) {
        const job = STORE.jobs[pool.next++]!;
        await runJob(pool, job, counter);
    }
}

function finishRun(pool: Pool) {
    if (STORE.pool !== pool) return;
    STORE.running = false; STORE.elapsed = (performance.now() - STORE.startTime) / 1000;
    STORE.pool = null; persistSnapshot(); emit();
}

export function startRun(config: { cases?: string[] } & Record<string, unknown>) {
    if (STORE.running) return;
    STORE.results = new Map();
    STORE.jobs = buildJobs(config);
    STORE.caseIds = config.cases || [];
    STORE.doneN = 0; STORE.running = true; STORE.startTime = performance.now(); STORE.elapsed = 0;
    const pool = makePool();
    STORE.pool = pool;
    emit();

    const counter = { done: 0 };
    const lanes = Array.from({ length: Math.max(1, poolSize()) }, () => lane(pool, counter));
    Promise.all(lanes).then(() => finishRun(pool));
}
export function stopRun() {
    if (STORE.pool) { STORE.pool.controller.abort(); STORE.pool = null; }
    STORE.running = false; persistSnapshot(); emit();
}
export function clearRun() {
    if (STORE.pool) { STORE.pool.controller.abort(); STORE.pool = null; }
    STORE.running = false; STORE.jobs = []; STORE.results = new Map();
    STORE.doneN = 0; STORE.elapsed = 0; STORE.caseIds = [];
    try { localStorage.removeItem(LS_KEY); } catch (_) {}
    emit();
}
