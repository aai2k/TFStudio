import { useWindowCopy } from './windowSession.js';

declare const React: typeof import('react');

type CopyId = ReturnType<typeof useWindowCopy> | undefined;
export type WindowProgress = number | 'running' | null;
export type WindowProgressWords = { working: string; workingPercent: (percent: number) => string };

type Listener = () => void;
const directSource = Symbol('window job');
const jobs = new Map<NonNullable<CopyId>, Map<symbol, NonNullable<WindowProgress>>>();
const listeners = new Map<NonNullable<CopyId>, Set<Listener>>();
// Match the delay for the in-window computing message in styles.css.
const PROGRESS_DELAY_MS = 150;
const titleTimers = new Map<NonNullable<CopyId>, ReturnType<typeof setTimeout>>();

/** Keep short jobs from flashing a busy state before the title shows progress. */
export function useProgressDelay(active: boolean) {
    const [elapsed, setElapsed] = React.useState(false);
    React.useEffect(() => {
        if (!active) {
            setElapsed(false);
            return;
        }
        const timer = setTimeout(() => setElapsed(true), PROGRESS_DELAY_MS);
        return () => clearTimeout(timer);
    }, [active]);
    return active && !elapsed;
}

function progressFor(copyId: CopyId): WindowProgress {
    if (copyId == null) return null;
    let active: WindowProgress = null;
    // A counter takes precedence over an indeterminate preview in the same window.
    for (const progress of jobs.get(copyId)?.values() ?? []) {
        if (typeof progress === 'number') active = typeof active === 'number' ? Math.min(active, progress) : progress;
        else active ??= progress;
    }
    return active;
}

/** Publish progress for an operation owned by the logical window copy. */
export function setWindowProgress(copyId: CopyId, progress: WindowProgress, source = directSource) {
    if (copyId == null) return;
    const previous = progressFor(copyId);
    const active = jobs.get(copyId) ?? new Map();
    if (progress === null) active.delete(source);
    else active.set(source, progress);
    if (active.size) jobs.set(copyId, active);
    else jobs.delete(copyId);
    const next = progressFor(copyId);
    if (previous === next) return;

    const notify = () => listeners.get(copyId)?.forEach(listener => listener());
    if (previous === null) {
        titleTimers.set(copyId, setTimeout(() => {
            titleTimers.delete(copyId);
            notify();
        }, PROGRESS_DELAY_MS));
    } else if (next === null) {
        clearTimeout(titleTimers.get(copyId));
        titleTimers.delete(copyId);
    }
    notify();
}

export function windowProgressOf(running: boolean, progress?: { done: number; total: number } | null): WindowProgress {
    if (!running) return null;
    if (!progress || !Number.isFinite(progress.done) || !Number.isFinite(progress.total) || progress.total <= 0) return 'running';
    return Math.max(0, Math.min(100, Math.floor(100 * progress.done / progress.total)));
}

/** Subscribe to one copy without updating other windows or the workspace layout. */
export function useWindowProgress(copyId: CopyId, readProgress = progressFor): WindowProgress {
    const subscribe = React.useCallback((listener: Listener) => {
        if (copyId == null) return () => {};
        const watching = listeners.get(copyId) ?? new Set();
        watching.add(listener);
        listeners.set(copyId, watching);
        return () => {
            watching.delete(listener);
            if (!watching.size) listeners.delete(copyId);
        };
    }, [copyId]);
    const snapshot = React.useCallback(() => readProgress(copyId), [copyId, readProgress]);
    return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Report progress for one mounted operation, with independent cleanup per caller. */
export function useReportWindowProgress(progress: WindowProgress) {
    const copyId = useWindowCopy();
    const [source] = React.useState(() => Symbol('mounted window job'));
    React.useEffect(() => {
        setWindowProgress(copyId, progress, source);
    }, [copyId, progress, source]);
    React.useEffect(() => () => setWindowProgress(copyId, null, source), [copyId, source]);
}

function titleProgressFor(copyId: CopyId): WindowProgress {
    return copyId != null && titleTimers.has(copyId) ? null : progressFor(copyId);
}

export function useWindowProgressTitle(copyId: CopyId, title: string, words: WindowProgressWords) {
    const progress = useWindowProgress(copyId, titleProgressFor);
    if (progress === null) return { short: '', description: title, nativeTitle: title };
    const counted = typeof progress === 'number';
    const short = counted ? `${progress}%` : '…';
    const description = counted ? words.workingPercent(progress) : words.working;
    return { short, description: `${title} · ${description}`, nativeTitle: `${short} · ${title}` };
}
