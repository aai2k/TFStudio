import { Channel, invoke } from '@tauri-apps/api/core';
import { scriptConsoleApi as desktop } from '../../src/backend/scriptConsole.ts';
import { parse } from '../../src-tauri/script-runtime/source/javascript/wire.mjs';

const active = new Map();
const outputs = new Set();
const encoder = new TextEncoder();

function mailbox() {
    let buffer = new SharedArrayBuffer(4 + 65536);
    let pending;
    function reply(line) {
        const bytes = encoder.encode(line);
        const data = new Uint8Array(buffer, 4);
        pending = bytes.byteLength > data.length ? line : undefined;
        if (!pending) data.set(bytes);
        const header = new Int32Array(buffer, 0, 1);
        Atomics.store(header, 0, bytes.byteLength);
        Atomics.notify(header, 0);
    }
    return {
        buffer, reply,
        resize(next) {
            buffer = next;
            reply(pending);
        },
    };
}

function routeReplies(worker, request, box, fail) {
    let waiting;
    const events = new Channel(line => {
        if (!line) return fail('The automation session closed.');
        try {
            const message = parse(line);
            if (message.hello) {
                if (message.error) return fail(message.error.message);
                worker.postMessage({ run: request, info: message, buffer: box.buffer });
            } else if (waiting !== undefined && message.id === waiting) {
                waiting = undefined;
                box.reply(line);
            } else {
                worker.postMessage({ line });
            }
        } catch (error) { fail(error); }
    });
    return { events, waitFor(id) { waiting = id; } };
}

function runWorker(runId, request) {
    if (!crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
        throw new Error('WebView scripts require cross-origin isolation and SharedArrayBuffer.');
    }
    if (active.has(runId)) throw new Error('Duplicate script run ID.');
    const box = mailbox();
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    let complete;
    const result = new Promise(resolve => { complete = resolve; });
    const fail = error => finish({ error: String(error) });
    const { events, waitFor } = routeReplies(worker, request, box, fail);
    const start = invoke('worker_script_start', { runId, request, events });
    let writing = start;
    const stop = () => finish({}, true);

    async function finish(end, stopped = false) {
        if (active.get(runId) !== stop) return;
        active.delete(runId);
        worker.terminate();
        try {
            await start;
            const answer = await invoke('worker_script_finish', { runId, end });
            if (stopped) complete({ state: 'stopped' });
            else if (end.error) complete({ state: 'error', text: end.error, line: end.line });
            else complete(answer);
        } catch (error) {
            complete({ state: 'error', text: String(error) });
        }
    }

    active.set(runId, stop);
    start.catch(fail);
    worker.onerror = event => fail(event.message);
    worker.onmessageerror = () => fail('Cannot decode script message.');
    worker.onmessage = ({ data }) => {
        if (data.kind === 'call' || data.kind === 'send') {
            if (data.kind === 'call') waitFor(data.id);
            // A job and an immediate AbortSignal must reach the same pipe in order.
            writing = writing.then(() => invoke('worker_script_send', { runId, line: data.line }));
            writing.catch(fail);
            return;
        }
        handle(runId, data, box, finish).catch(fail);
    };
    return result;
}

async function handle(runId, data, box, finish) {
    switch (data.kind) {
        case 'resize': return box.resize(data.buffer);
        case 'finish': return finish(data.end);
        case 'print':
            for (const output of outputs) output({ runId, lines: data.args.split(/\r?\n/), dropped: 0 });
            return box.reply('{}');
        case 'file': {
            try {
                const result = await invoke('worker_script_file', { runId, file: data.args });
                box.reply(JSON.stringify({ result }));
            } catch (error) {
                box.reply(JSON.stringify({ failure: String(error) }));
            }
            return;
        }
    }
}

export const scriptConsoleApi = {
    ...desktop,
    async runScript(id, request) {
        return request.language === 'javascript' ? runWorker(id, request) : desktop.runScript(id, request);
    },
    async stopScript(id) {
        const stop = active.get(id);
        if (!stop) return desktop.stopScript(id);
        await stop();
        return true;
    },
    async onScriptOutput(callback) {
        const unsubscribe = await desktop.onScriptOutput(callback);
        outputs.add(callback);
        return () => { outputs.delete(callback); unsubscribe(); };
    },
};
