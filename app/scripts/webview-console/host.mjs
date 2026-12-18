import { Channel, invoke } from '@tauri-apps/api/core';
import { scriptConsoleApi as desktop } from '../../src/backend/scriptConsole.ts';
import { parse } from '../../src-tauri/script-runtime/source/javascript/wire.mjs';

const active = new Map();
const outputs = new Set();
const encoder = new TextEncoder();

function mailbox(runId, fail) {
    if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
        if (location.protocol !== 'tauri:') {
            throw new Error('This WebView needs the packaged app to run JavaScript scripts.');
        }
        const token = crypto.randomUUID();
        let sequence = 0;
        return {
            token,
            reply(line) {
                invoke('worker_script_reply', { runId, token, sequence: ++sequence, line }).catch(fail);
            },
        };
    }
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
                worker.postMessage({ run: request, info: message, buffer: box.buffer, token: box.token });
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
    if (active.has(runId)) throw new Error('Duplicate script run ID.');
    const fail = error => finish({ error: String(error) });
    const box = mailbox(runId, fail);
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    let complete;
    const result = new Promise(resolve => { complete = resolve; });
    const { events, waitFor } = routeReplies(worker, request, box, fail);
    const start = invoke('worker_script_start', { runId, request, events, token: box.token });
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
            let reply;
            try {
                reply = await invoke('worker_script_file', { runId, file: data.args });
            } catch (error) {
                reply = { failure: { message: String(error) } };
            }
            if (data.port) {
                data.port.postMessage(reply);
                data.port.close();
            } else box.reply(JSON.stringify(reply));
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
