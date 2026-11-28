import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads';

const CHANNEL = new MessageChannel();
const signal = new Int32Array(new SharedArrayBuffer(4));
const worker = new Worker(new URL('./wire-worker.mjs', import.meta.url), {
    workerData: { port: CHANNEL.port2, signal }, transferList: [CHANNEL.port2],
});
const pending = new Map();
let nextId = 0;

function result(reply) {
    if (reply.error) throw Object.assign(new Error(reply.error.message), reply.error);
    return reply.result;
}

function dead(error) {
    for (const { reject } of pending.values()) reject(error);
    if (pending.size === 0) process.emit('uncaughtException', error);
    pending.clear();
}

export const startup = new Promise((resolve, reject) => {
    worker.once('message', message => message.error ? reject(new Error(message.error)) : resolve(message));
    worker.on('error', dead);
});

worker.on('message', reply => {
    if (!reply.id) return;
    const job = pending.get(reply.id);
    if (!job) return;
    if (reply.progress) {
        job.hooks[reply.progress.hook]?.(...reply.progress.args);
    } else {
        pending.delete(reply.id);
        try { job.resolve(result(reply)); }
        catch (error) { job.reject(error); }
    }
});

export const finish = end => worker.postMessage({ end });

export function call(name, args) {
    Atomics.store(signal, 0, 0);
    worker.postMessage({ sync: true, request: { id: ++nextId, call: name, args } });
    Atomics.wait(signal, 0, 0);
    return result(receiveMessageOnPort(CHANNEL.port1).message);
}

export function job(name, args, hooks) {
    const id = ++nextId;
    const stop = hooks?.signal;
    const abort = () => worker.postMessage({ request: { stop: id } });
    const callbacks = Object.keys(hooks || {}).filter(key => typeof hooks[key] === 'function');
    const response = new Promise((resolve, reject) => {
        pending.set(id, { hooks, resolve, reject });
        stop?.addEventListener('abort', abort, { once: true });
        worker.postMessage({ request: { id, call: name, args, hooks: callbacks, stopped: stop?.aborted || undefined } });
    });
    return response.finally(() => stop?.removeEventListener('abort', abort));
}
