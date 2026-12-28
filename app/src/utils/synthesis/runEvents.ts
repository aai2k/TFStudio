import { onSynthesis, stopSynthesis, type SynthesisEvent } from '../../backend/index.ts';

// Native events can arrive before the start command returns its run number.
// Subscribe first, then replay only this run's events once its number is known.
export async function runSynthesis<T extends object>(
    signal: AbortSignal | undefined,
    start: () => Promise<number>,
    handle: (event: SynthesisEvent) => T | undefined,
    ended: (reason: 'stopped' | 'workerError', extra?: { message: string }) => T,
): Promise<T> {
    let run: number | undefined;
    const queued: SynthesisEvent[] = [];
    let finish!: (result: T) => void;
    const done = new Promise<T>(resolve => { finish = resolve; });
    const receive = (event: SynthesisEvent) => {
        if (signal?.aborted) return;
        if (run === undefined) queued.push(event);
        else if (event.run === run) {
            const result = handle(event);
            if (result) finish(result);
        }
    };
    const onAbort = () => {
        void stopSynthesis(run!);
        finish(ended('stopped'));
    };
    const stopListening = await onSynthesis(receive);
    try {
        if (signal?.aborted) return ended('stopped');
        try {
            run = await start();
        } catch (error) {
            return ended('workerError', { message: String((error as Error | null)?.message ?? error) });
        }
        signal?.addEventListener('abort', onAbort);
        if (signal?.aborted) onAbort();
        else queued.forEach(receive);
        queued.length = 0;
        return await done;
    } finally {
        signal?.removeEventListener('abort', onAbort);
        stopListening();
    }
}
