import { runWithDesign } from '../../src-tauri/script-runtime/source/javascript/console-session.mjs';
import { requireModule } from './fs.mjs';
import { inspect } from './util.mjs';
import { finish, print, start } from './transport.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const log = (...args) => print(args.map(arg => typeof arg === 'string' ? arg : inspect(arg)).join(' '));
const output = { log, info: log, warn: log, error: log, debug: log };
let fileName;
let finished = false;

function end(result) {
    if (finished) return;
    finished = true;
    finish(result);
}

function failed(error) {
    // The function constructor inserts two lines before the body, plus the strict directive.
    const location = error?.stack?.match(/tfstudio-console\.js:(\d+):(\d+)/);
    const line = location ? Number(location[1]) - 3 : null;
    const text = error instanceof Error ? String(error) : inspect(error);
    end({ error: line ? `${text}\n    at ${fileName}:${line}:${location[2]}` : text, line });
}

self.addEventListener('unhandledrejection', event => failed(event.reason));
self.addEventListener('error', event => failed(event.error || new Error(event.message)));
start(session => {
    fileName = session.run.fileName || 'script.js';
    runWithDesign(session, tf => {
        const program = new AsyncFunction('tf', 'console', 'require',
            `'use strict';\n${session.run.text}\n//# sourceURL=tfstudio-console.js`);
        return program(tf, output, requireModule);
    }).then(end, failed);
});
