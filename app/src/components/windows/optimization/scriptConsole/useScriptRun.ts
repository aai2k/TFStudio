import type { scriptConsoleApi, OutputLine, ScriptAnswer, ScriptFile, ScriptOutput } from '../../../../backend/scriptConsole.js';
import type en from '../../../../constants/locales/en.js';
import type { useDesign } from '../../../../state/DesignContext.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { designAtRun } from '../../../../state/runDesignApply.js';
import { pythonStatus } from './scriptLanguage.js';

declare const React: typeof import('react');
const { useEffect, useRef, useState } = React;
type Context = ReturnType<typeof useDesign>;
type Words = typeof en.scriptConsole;
export type ScriptApi = typeof scriptConsoleApi;
type StartDesign = ReturnType<typeof designAtRun>;
type Run = { id: string; started: number; invoked: boolean; stopRequested: boolean; design: StartDesign; unsubscribe?: () => void };

export { designAtRun };

function applyResult(z: Words, design: SavedDesign, start: StartDesign, current: Context): string {
    const result = current.applyRunDesign(start, design);
    return 'reason' in result ? z.notApplied[result.reason] : z.applied;
}

export function finishRun(z: Words, answer: ScriptAnswer, start: StartDesign, current: Context): string[] {
    switch (answer.state) {
        case 'done':
            if (answer.invalid) return [z.notADesign(answer.invalid)];
            return answer.design ? [applyResult(z, answer.design, start, current)] : [];
        case 'error': return [answer.text || z.noAnswer];
        case 'stopped': return [z.stoppedNote];
        case 'refused': return [z.refused];
        case 'unavailable': return [z.desktopOnly];
        case 'noPython': return [pythonStatus(z, answer).text];
        case 'noFolder': return [z.folderGone(answer.folder)];
    }
}

function endedStatus(z: Words, state: ScriptAnswer['state'], started: number) {
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (state === 'done') return z.doneIn(seconds);
    if (state === 'stopped') return z.stoppedAfter(seconds);
    return state === 'error' || state === 'refused' ? z.failedAfter(seconds) : '';
}

export function errorText(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

async function invokeRun(api: ScriptApi, run: Run, request: Parameters<ScriptApi['runScript']>[1],
    active: () => boolean, receive: (output: ScriptOutput) => void) {
    try {
        run.unsubscribe = await api.onScriptOutput(receive);
        if (!active()) return;
        run.invoked = true;
        return await api.runScript(run.id, request);
    } finally {
        run.unsubscribe?.();
    }
}

export function useScriptRun({ z, api, context, append, clearOutput, markError }: {
    z: Words; api: ScriptApi | undefined; context: Context; append: (lines: OutputLine[], dropped?: number) => void;
    clearOutput: () => void; markError: (line: number) => void;
}) {
    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState('');
    const active = useRef<Run | null>(null);
    const latest = useRef({ context, z, append, api });
    latest.current = { context, z, append, api };

    useEffect(() => () => {
        const run = active.current;
        if (!run) return;
        active.current = null;
        run.unsubscribe?.();
        delete run.unsubscribe;
        const last = latest.current;
        if (run.invoked) void last.api?.stopScript(run.id).catch(() => {});
        last.append([last.z.stoppedClosed]);
    }, []);

    useEffect(() => {
        if (!running) return;
        const timer = setInterval(() => {
            const run = active.current;
            if (run) setStatus(latest.current.z.running(Math.floor((Date.now() - run.started) / 1000)));
        }, 1000);
        return () => clearInterval(timer);
    }, [running]);

    const complete = (run: Run, answer: ScriptAnswer) => {
        if (active.current !== run) return;
        active.current = null;
        const last = latest.current;
        const outcome: ScriptAnswer = run.stopRequested ? { state: 'stopped' } : answer;
        last.append(finishRun(last.z, outcome, run.design, last.context));
        if (outcome.state === 'error' && outcome.line) markError(outcome.line);
        setRunning(false);
        setStatus(endedStatus(last.z, outcome.state, run.started));
    };

    const start = async (script: ScriptFile) => {
        if (!script.text.trim() || active.current) return;
        const run: Run = {
            id: crypto.randomUUID(), started: Date.now(), invoked: false, stopRequested: false, design: designAtRun(context),
        };
        active.current = run;
        clearOutput();
        setRunning(true);
        setStatus(z.running(0));
        if (!api) {
            complete(run, { state: 'unavailable' });
            return;
        }
        try {
            const request = { ...script, design: context.hasActiveDesign ? context.design : null };
            const answer = await invokeRun(api, run, request, () => active.current === run, output => {
                if (active.current === run && output.runId === run.id) append(output.lines, output.dropped);
            });
            if (answer) complete(run, answer);
        } catch (error) {
            complete(run, { state: 'error', text: errorText(error) });
        }
    };

    const stop = async () => {
        const run = active.current;
        if (!run) return;
        run.stopRequested = true;
        if (!run.invoked) {
            complete(run, { state: 'stopped' });
            return;
        }
        try {
            await api?.stopScript(run.id);
        } catch (error) {
            if (active.current === run) append([errorText(error)]);
        }
    };

    return { running, status, start, stop, clearStatus: () => setStatus('') };
}
