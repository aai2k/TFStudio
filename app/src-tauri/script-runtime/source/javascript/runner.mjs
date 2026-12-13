import { writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { format, inspect } from 'node:util';
import vm from 'node:vm';
import { Design, TFStudio as StudioObjects } from './objects.mjs';
import { call, finish, startup } from './wire-client.mjs';

// The console, openDesign, newDesign and copy all construct the same bundled Design.
Object.defineProperty(Design.prototype, 'renderAppearance', {
    configurable: true, writable: true,
    value(options = {}) {
        return call('renderAppearance', [this._data, options]);
    },
});

function opticalReport(name, options, design) {
    if (design !== null && !(design instanceof Design)) {
        throw new Error(`${name}: design must be a Design`);
    }
    return call(name, design ? [options, design._data] : [options]);
}

class TFStudio extends StudioObjects {
    listAppearanceCoatings() {
        return call('listAppearanceCoatings', []);
    }

    antireflectionLimit(options = {}, design = null) {
        return opticalReport('antireflectionLimit', options, design);
    }

    tiltedAdmittances(options = {}, design = null) {
        return opticalReport('tiltedAdmittances', options, design);
    }
}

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

const unnamed = design => JSON.stringify({ ...design, name: undefined });

function changedDesign(left, before) {
    if (left instanceof Design) {
        return unnamed(left._data) === before ? {} : { design: left._data };
    }
    if (left === null) return before === null ? {} : { invalid: 'tf.design is null.' };
    if (Array.isArray(left)) return { invalid: 'tf.design is an array.' };
    if (typeof left === 'object') return { invalid: 'tf.design is an object that is not a Design.' };
    return { invalid: `tf.design is a ${typeof left}.` };
}

async function main() {
    const { run, info } = await startup;
    fileName = run.fileName || fileName;
    const tf = new TFStudio(info);
    tf.design = run.design ? new Design(run.design) : null;
    const before = run.design ? unnamed(run.design) : null;
    const require = createRequire(run.filePath || import.meta.url);
    const program = new vm.Script(`(async function (tf, console, require) {'use strict';\n${run.text}\n})`,
        { filename: fileName, lineOffset: -1 });
    await program.runInThisContext()(tf, console, require);
    end(changedDesign(tf.design ?? null, before));
}

main().catch(failed);
