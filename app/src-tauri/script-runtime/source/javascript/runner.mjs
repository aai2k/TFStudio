import { writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { format, inspect } from 'node:util';
import vm from 'node:vm';
import { runWithDesign } from './console-session.mjs';
import { finish, startup } from './wire-client.mjs';

// The automation pipe stays with the wire worker. Scripts have no input stream.
Object.defineProperty(process, 'stdin', { value: Readable.from([]) });
process.stdout.write = process.stderr.write.bind(process.stderr);
function print(...args) { writeSync(2, format(...args) + '\n'); }
const console = { log: print, info: print, warn: print, error: print, debug: print };

let fileName = 'script.js';
let finished = false;

function end(result) {
    if (finished) return;
    finished = true;
    finish(result);
}

function failed(error) {
    const text = error instanceof Error ? String(error.stack || error).split('\n')
        .filter(line => !/^\s+at /.test(line) || line.includes(` ${fileName}:`) || line.includes(`(${fileName}:`))
        .join('\n') : inspect(error);
    const name = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const line = new RegExp(`(?:^|[\\s(])${name}:(\\d+)`, 'm').exec(text)?.[1];
    end({ error: text, line: line ? Number(line) : null });
}

process.on('uncaughtException', failed);
process.on('unhandledRejection', failed);

async function main() {
    const session = await startup;
    const { run } = session;
    fileName = run.fileName || fileName;
    const require = createRequire(run.filePath || import.meta.url);
    const program = new vm.Script(`(async function (tf, console, require) {'use strict';\n${run.text}\n})`,
        { filename: fileName, lineOffset: -1 });
    end(await runWithDesign(session, tf => program.runInThisContext()(tf, console, require)));
}

main().catch(failed);
