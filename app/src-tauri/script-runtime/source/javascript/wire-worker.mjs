import { writeSync } from 'node:fs';
import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import { parentPort, workerData } from 'node:worker_threads';
import { encode, parse } from './wire.mjs';

const { port, signal } = workerData;
const syncCalls = new Set();
const jobs = new Set();
let ended = false;
let disconnectError;

function send(message) {
    const bytes = Buffer.from(encode(message) + '\n');
    let written = 0;
    while (written < bytes.length) written += writeSync(1, bytes, written, bytes.length - written);
}

function respond(reply) {
    if (syncCalls.delete(reply.id)) {
        port.postMessage(reply);
        Atomics.store(signal, 0, 1);
        Atomics.notify(signal, 0);
    } else {
        if (!reply.progress) jobs.delete(reply.id);
        parentPort.postMessage(reply);
    }
}

parentPort.on('message', ({ sync, request, end }) => {
    if (end) {
        ended = true;
        send(JSON.parse(JSON.stringify({ end })));
        return;
    }
    if (request.id) (sync ? syncCalls : jobs).add(request.id);
    if (disconnectError) {
        if (request.id) respond({ id: request.id, error: disconnectError });
        return;
    }
    try { send(request); }
    catch (error) {
        if (request.id) respond({ id: request.id, error: { message: error.message } });
    }
});

let run, ready = false;
function disconnected(message) {
    if (ended || disconnectError) return;
    disconnectError = { message };
    if (!ready) parentPort.postMessage({ error: message });
    for (const id of [...syncCalls, ...jobs]) respond({ id, error: disconnectError });
}

// fd 0 is a pipe from the host. A blocking fs read on Windows can keep
// process.exit() waiting for the worker to shut down.
const stream = new Socket({ fd: 0, readable: true, writable: false });
const input = createInterface({ input: stream, crlfDelay: Infinity });
input.on('line', line => {
    let message;
    try { message = parse(line); }
    catch (error) { disconnected(error.message); return; }
    if (ready) respond(message);
    else if (run) {
        ready = true;
        parentPort.postMessage(message.error ? { error: message.error.message } : { run, info: message });
    } else {
        run = message;
    }
});
input.on('error', error => disconnected(error.message));
input.on('close', () => disconnected('The automation session closed'));
