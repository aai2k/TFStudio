import { listen, send, sync } from '../../../../scripts/webview-console/transport.mjs';

let nextId = 0;
const pending = new Map();
const apiError = error => Object.assign(new Error(error.message), error);

export function call(name, args) {
    const reply = sync('api', { id: ++nextId, call: name, args });
    if (reply.error) throw apiError(reply.error);
    return reply.result;
}

listen(({ id, progress, result, error }) => {
    const job = pending.get(id);
    if (!job) return;
    if (progress) job.hooks[progress.hook]?.(...progress.args);
    else if (error) job.reject(apiError(error));
    else job.resolve(result);
});

export async function job(name, args, hooks) {
    const id = ++nextId;
    const signal = hooks?.signal;
    const stop = () => send({ stop: id });
    const callbacks = Object.keys(hooks || {}).filter(key => typeof hooks[key] === 'function');
    signal?.addEventListener('abort', stop, { once: true });
    try {
        return await new Promise((resolve, reject) => {
            pending.set(id, { hooks, resolve, reject });
            send({ id, call: name, args, hooks: callbacks, stopped: signal?.aborted || undefined });
        });
    } finally {
        signal?.removeEventListener('abort', stop);
        pending.delete(id);
    }
}
