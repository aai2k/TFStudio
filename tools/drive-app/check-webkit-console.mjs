// Linux with WebKitGTK and Node 24. Use xvfb-run -a on a host without a desktop.
//   node tools/drive-app/check-webkit-console.mjs /path/to/TFStudio [script.js]
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [exe, file] = process.argv.slice(2);
if (process.platform !== 'linux' || !exe) throw Error('Expected a TFStudio executable on Linux');
const script = readFileSync(file || new URL('./check-webview-console.js', import.meta.url), 'utf8');

async function localAddress() {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const address = '127.0.0.1:' + probe.address().port;
    probe.close();
    await once(probe, 'close');
    return address;
}

async function waitFor(read, timeout, message) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const value = await read();
        if (value) return value;
        await sleep(150);
    }
    throw Error(message);
}

async function pageSocket(address, app) {
    if (app.exitCode !== null || app.signalCode) throw Error('TFStudio exited with ' + (app.signalCode || app.exitCode));
    const html = await fetch('http://' + address, { signal: AbortSignal.timeout(1000) })
        .then(response => response.text()).catch(() => '');
    // Auxiliary windows can also be listed. Only the main page has console access.
    const page = html.match(/<tr>.*?<\/tr>/gs)?.find(row => /tauri:\/\/localhost\/?(?:index\.html)?</.test(row));
    return page?.match(/\/socket\/\d+\/\d+\/WebPage/)?.[0];
}

// The inspector may expose the page directly or wrap Runtime messages in a Target.
async function inspector(socket) {
    const pending = new Map();
    let targetId, id = 0;
    socket.onmessage = event => {
        let message = JSON.parse(event.data);
        if (message.method === 'Target.targetCreated') targetId ||= message.params.targetInfo.targetId;
        if (message.method === 'Target.dispatchMessageFromTarget') message = JSON.parse(message.params.message);
        pending.get(message.id)?.(message);
    };
    await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
    for (let i = 0; i < 20 && !targetId; i++) await sleep(50);
    return async function evaluate(expression) {
        const key = ++id;
        const call = { id: key, method: 'Runtime.evaluate', params: { expression, returnByValue: true } };
        const request = targetId ? { id: ++id, method: 'Target.sendMessageToTarget',
            params: { targetId, message: JSON.stringify(call) } } : call;
        let timer;
        const reply = await new Promise((ok, fail) => {
            pending.set(key, ok);
            timer = setTimeout(() => fail(Error('WebKit inspector did not reply')), 10000);
            socket.send(JSON.stringify(request));
        }).finally(() => { pending.delete(key); clearTimeout(timer); });
        if (reply.error || reply.result.wasThrown) throw Error(JSON.stringify(reply));
        return reply.result.result.value;
    };
}

async function check(evaluate) {
    console.log(await evaluate('JSON.stringify({url:location.href,isolated:crossOriginIsolated,shared:typeof SharedArrayBuffer})'));
    await waitFor(() => evaluate('typeof window.electronAPI?.runScript === "function"'), 15000, 'Script API missing');
    await evaluate('Promise.resolve(' + script + '\n).then(value=>window.__check={value},' +
        'error=>window.__check={error:String(error),stack:error.stack}); true');
    const result = await waitFor(() => evaluate('window.__check || null'), 90000, 'Script check did not finish');
    console.log(JSON.stringify(result));
    if (!result.value?.passed) process.exitCode = 1;
}

const address = await localAddress();
const root = mkdtempSync(resolve(tmpdir(), 'tfstudio-inspector-'));
let app, socket;
try {
    mkdirSync(root + '/profile');
    mkdirSync(root + '/data/Materials', { recursive: true });
    writeFileSync(root + '/profile/settings.json', JSON.stringify({ updateCheckEnabled: false, language: 'en' }));
    app = spawn(resolve(exe), [], {
        cwd: root, stdio: ['ignore', 'inherit', 'inherit'],
        env: {
            ...process.env, WEBKIT_INSPECTOR_HTTP_SERVER: address,
            TFSTUDIO_USER_DATA_DIR: root + '/profile', TFSTUDIO_DATA_DIR: root + '/data',
            XDG_CONFIG_HOME: root + '/config', XDG_CACHE_HOME: root + '/cache', XDG_DATA_HOME: root + '/share',
        },
    });
    await once(app, 'spawn');
    const path = await waitFor(() => pageSocket(address, app), 30000, 'No TFStudio page in WebKit inspector');
    socket = new WebSocket('ws://' + address + path);
    await check(await inspector(socket));
} finally {
    socket?.close();
    if (app?.pid && app.exitCode === null && !app.signalCode) {
        const stopped = once(app, 'exit');
        app.kill('SIGTERM');
        const timer = setTimeout(() => app.kill('SIGKILL'), 2000);
        await stopped;
        clearTimeout(timer);
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
