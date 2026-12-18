import { Buffer } from 'buffer/index.js';
import { asyncFile, sync } from './transport.mjs';

const constants = { F_OK: 0, COPYFILE_EXCL: 1 };

function file(op, path, options = {}, decode = result => result ?? undefined) {
    if (typeof path !== 'string') throw new TypeError('Expected a file path.');
    return { args: { op, path, ...options }, decode };
}

function encoding(options, fallback) {
    const name = typeof options === 'string' ? options : options?.encoding;
    if (name == null) return fallback;
    if (!Buffer.isEncoding(name)) throw new TypeError('Unsupported encoding: ' + name);
    return name;
}

function mode(value, fallback) {
    if (value === undefined) return fallback;
    if (typeof value === 'string' && /^[0-7]+$/.test(value)) value = parseInt(value, 8);
    if (!Number.isInteger(value) || value < 0 || value > 0o7777) throw new RangeError('Invalid file mode.');
    return value;
}

function write(path, data, options, defaultFlag) {
    const flag = options?.flag ?? defaultFlag;
    const permissions = mode(options?.mode, 0o666);
    if (typeof data === 'string') data = Buffer.from(data, encoding(options, 'utf8'));
    if (!ArrayBuffer.isView(data)) throw new TypeError('Expected text, Buffer or a typed array.');
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    return file('write', path, { data: bytes.toString('base64'), flag, mode: permissions });
}

function typed({ kind, ...fields }) {
    return Object.assign(fields, {
        isFile: () => kind === 'file',
        isDirectory: () => kind === 'directory',
        isSymbolicLink: () => kind === 'symlink',
    });
}

function stat(path, follow, options) {
    if (options?.bigint) throw new Error('BigInt file statistics are not supported.');
    const request = file('stat', path, { follow }, result => {
        const info = typed(result);
        for (const name of ['atime', 'mtime', 'birthtime']) info[name] = new Date(info[name + 'Ms']);
        return info;
    });
    request.allowMissing = options?.throwIfNoEntry === false;
    return request;
}

// A request describes one native operation, shared by sync, promise and callback callers.
const requests = {
    readFile(path, options) {
        const name = encoding(options);
        if (options?.flag && !['r', 'r+'].includes(options.flag)) throw new Error('Unsupported read flag.');
        return file('read', path, {}, data => {
            const bytes = Buffer.from(data, 'base64');
            return name ? bytes.toString(name) : bytes;
        });
    },
    writeFile: (path, data, options) => write(path, data, options, 'w'),
    appendFile: (path, data, options) => write(path, data, options, 'a'),
    stat: (path, options) => stat(path, true, options),
    lstat: (path, options) => stat(path, false, options),
    access(path, mode = constants.F_OK) {
        if (mode !== constants.F_OK) throw new Error('Only existence checks are supported.');
        return file('stat', path, { follow: true }, () => undefined);
    },
    mkdir(path, options) {
        const permissions = typeof options === 'object' ? options?.mode : options;
        return file('mkdir', path, { recursive: options?.recursive ?? false, mode: mode(permissions, 0o777) });
    },
    mkdtemp: prefix => file('mkdtemp', prefix),
    readdir(path, options) {
        if (options?.recursive) throw new Error('Recursive readdir is not supported.');
        const types = options?.withFileTypes ?? false;
        return file('readdir', path, { types }, entries => types ? entries.map(typed) : entries);
    },
    realpath: path => file('realpath', path),
    readlink: path => file('readlink', path),
    copyFile(path, dest, flags = 0) {
        if (flags !== 0 && flags !== constants.COPYFILE_EXCL) throw new Error('Unsupported copy mode.');
        return file('copy', path, { dest, exclusive: flags === constants.COPYFILE_EXCL });
    },
    rename: (path, dest) => file('rename', path, { dest }),
    unlink: path => file('unlink', path),
    rmdir: path => file('rmdir', path),
    rm: (path, options) => file('remove', path, {
        recursive: options?.recursive ?? false, force: options?.force ?? false,
    }),
};

function missing(request, error) {
    if (!request.allowMissing || error.code !== 'ENOENT') throw error;
}

function runSync(request) {
    try { return request.decode(sync('file', request.args)); }
    catch (error) { return missing(request, error); }
}

async function runAsync(request) {
    try { return request.decode(await asyncFile(request.args)); }
    catch (error) { return missing(request, error); }
}

const fs = {
    constants, promises: { constants },
    existsSync(path) {
        try { fs.accessSync(path); return true; }
        catch { return false; }
    },
};

for (const [name, makeRequest] of Object.entries(requests)) {
    fs[name + 'Sync'] = (...args) => runSync(makeRequest(...args));
    fs.promises[name] = async (...args) => runAsync(makeRequest(...args));
    fs[name] = (...args) => {
        const callback = args.pop();
        if (typeof callback !== 'function') throw new TypeError('Expected a callback.');
        fs.promises[name](...args).then(value => callback(null, value), callback);
    };
}
export default fs;
