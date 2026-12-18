import buffer from 'buffer/index.js';
import crypto from './crypto.mjs';
import fs from './fs.mjs';
import { createRequire } from './modules.mjs';
import { createPath } from './path.mjs';
import { sync } from './transport.mjs';
import { util } from './util.mjs';

// Each script has a fresh worker. A local override never mutates the desktop
// process or another run, and reading one variable never transfers the rest.
function environment() {
    return new Proxy(Object.create(null), {
        get(values, name) {
            if (typeof name !== 'string') return undefined;
            if (!(name in values)) values[name] = sync('file', { op: 'env', path: name }) ?? undefined;
            return values[name];
        },
        set(values, name, value) {
            values[name] = String(value);
            return true;
        },
        deleteProperty(values, name) {
            values[name] = undefined;
            return true;
        },
    });
}

function operatingSystem({ platform, arch, home, tmpdir, parallelism }) {
    return {
        EOL: platform === 'win32' ? '\r\n' : '\n',
        homedir: () => home, tmpdir: () => tmpdir,
        platform: () => platform, arch: () => arch,
        type: () => ({ win32: 'Windows_NT', linux: 'Linux', darwin: 'Darwin' })[platform],
        endianness: () => new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 'LE' : 'BE',
        availableParallelism: () => parallelism,
    };
}

export function runtime(run, console) {
    const info = sync('file', { op: 'info', path: '' });
    const path = createPath(info.platform, info.cwd);
    const filename = path.resolve(run.filePath || run.fileName || 'script.js');
    const process = {
        cwd: () => info.cwd, platform: info.platform, arch: info.arch, env: environment(),
        nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)),
    };
    Object.assign(globalThis, { global: globalThis, process, Buffer: buffer.Buffer, console });
    const builtins = new Map(Object.entries({
        fs, 'fs/promises': fs.promises, path, 'path/win32': path.win32, 'path/posix': path.posix,
        os: operatingSystem(info), process, util, crypto, buffer, console,
    }));
    const require = createRequire({ fs, path, filename, builtins, builtinNames: __TFSTUDIO_NODE_BUILTINS__ });
    return { require, filename, dirname: path.dirname(filename) };
}
