import { createWindowSession, useWindowSession } from '../../windowSession.js';
import { startPreparedCharacterization, stopCharacterization, type Handle } from '../nkCharacterization/characterizationRun.js';
import type { CharacterizationRequest } from '../../../../backend/types/CharacterizationRequest.js';
import type { Design } from './model.js';
import { jobKey, solverRecord, type FitJob, type FitRecord } from './fitModel.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;
type Stage = { stage: string; done?: number; total?: number };
type Progress = { done: number; total: number; job: FitJob; stage: Stage | null; running: boolean; cancelled: boolean };

const resultSession = createWindowSession({ records: {} as Record<string, FitRecord> }, { scope: 'design' });
const mark = (job: FitJob, status: FitRecord['status'], reason?: string, detail?: string): FitRecord =>
    ({ rowId: job.rowId, family: job.family, signature: job.signature, status, reason, detail });

function mergeRecords(old: Record<string, FitRecord>, rows: FitRecord[]) {
    const next = { ...old };
    for (const row of rows) {
        const key = jobKey(row), previous = old[key];
        const pending = ['queued', 'running', 'cancelled', 'notRun'].includes(row.status);
        next[key] = pending && previous?.signature === row.signature ? { ...previous, ...row } : row;
    }
    return next;
}

function solve(design: Design, job: FitJob, request: Omit<CharacterizationRequest, 'design'>, signal: AbortSignal,
    setProgress: (stage: Stage | null) => void) {
    return new Promise<FitRecord>((resolve) => {
        const workerRef: { current: Handle | null } = { current: null };
        const ignore = () => {};
        const abort = () => {
            stopCharacterization(workerRef, ignore);
            resolve(mark(job, 'cancelled'));
        };
        if (signal.aborted) { abort(); return; }
        signal.addEventListener('abort', abort, { once: true });
        startPreparedCharacterization({
            design, signature: job.signature, stop: ignore, setRunning: ignore, setStartedAt: ignore,
            workerRef, setProgress,
            patchRunState: ({ result }) => {
                signal.removeEventListener('abort', abort);
                resolve(solverRecord(job, result));
            },
        }, { measurementMode: job.family, request });
    });
}

async function runJob(design: Design, job: FitJob, signal: AbortSignal, stage: (value: Stage | null) => void) {
    try {
        const prepared = job.prepare();
        return 'reason' in prepared ? mark(job, 'skipped', prepared.reason, prepared.detail)
            : await solve(design, job, prepared.request, signal, stage);
    } catch (error) {
        return mark(job, 'failed', 'failed', String(error));
    }
}

export function useBatchFit(design: Design) {
    const [{ records }, setField] = useWindowSession(resultSession, design);
    const [progress, setProgress] = useState<Progress | null>(null);
    const active = useRef<AbortController | null>(null);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; active.current?.abort(); };
    }, []);
    function save(rows: FitRecord[]) {
        setField('records', old => mergeRecords(old, rows));
    }
    async function start(jobs: FitJob[]) {
        if (!jobs.length || active.current) return;
        const controller = new AbortController();
        active.current = controller;
        save(jobs.map(job => mark(job, 'queued')));
        let done = 0;
        for (const job of jobs) {
            if (controller.signal.aborted) break;
            const base = { done, total: jobs.length, job, running: true, cancelled: false };
            save([mark(job, 'running')]);
            setProgress({ ...base, stage: null });
            const result = await runJob(design, job, controller.signal, stage => setProgress({ ...base, stage }));
            save([result]);
            if (result.status === 'cancelled') break;
            done++;
        }
        const cancelled = controller.signal.aborted;
        if (cancelled) save(jobs.slice(done).map((job, i) => mark(job, i === 0 ? 'cancelled' : 'notRun')));
        active.current = null;
        if (mounted.current) setProgress({ done, total: jobs.length, job: jobs[Math.min(done, jobs.length - 1)]!,
            stage: null, running: false, cancelled });
    }
    return { records, progress, start, cancel: () => active.current?.abort() };
}
