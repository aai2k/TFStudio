import { runWithDesign } from '../../src-tauri/script-runtime/source/javascript/console-session.mjs';
import { runtime } from './runtime.mjs';
import { format, inspect } from './util.mjs';
import { finish, print, start } from './transport.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const log = (...args) => print(format(...args));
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
    // JavaScriptCore reports the function as anonymous@ with coordinates on the error.
    const anonymous = error?.stack?.startsWith('anonymous@\n') && !error.sourceURL;
    const row = location ? Number(location[1]) : anonymous && error.line;
    const column = location ? location[2] : error?.column;
    const line = row > 3 ? row - 3 : null;
    const text = error instanceof Error ? String(error) : inspect(error);
    end({ error: line ? `${text}\n    at ${fileName}:${line}:${column}` : text, line });
}

self.addEventListener('unhandledrejection', event => failed(event.reason));
self.addEventListener('error', event => failed(event.error || new Error(event.message)));
start(session => {
    fileName = session.run.fileName || 'script.js';
    runWithDesign(session, tf => {
        const { require, filename, dirname } = runtime(session.run, output);
        const program = new AsyncFunction('tf', 'console', 'require', '__filename', '__dirname',
            `'use strict';\n${session.run.text}\n//# sourceURL=tfstudio-console.js`);
        return program(tf, output, require, filename, dirname);
    }).then(end, failed);
});
