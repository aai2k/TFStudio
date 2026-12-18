import { sync } from './transport.mjs';

function file(op, path = '', data, exclusive = false) {
    if (typeof path !== 'string') throw new TypeError('Expected a file path.');
    return sync('file', { op, path, data, exclusive });
}

function textOptions(options, flags) {
    const encoding = typeof options === 'string' ? options : options?.encoding;
    if (!/^utf-?8$/i.test(encoding)) throw new Error('Only UTF-8 text files are supported.');
    const flag = options?.flag ?? flags[0];
    if (!flags.includes(flag)) throw new Error(`Unsupported file flag: ${flag}`);
    return flag;
}

const fs = {
    readFileSync(path, options) {
        textOptions(options, ['r']);
        return file('read', path);
    },
    writeFileSync(path, data, options = {}) {
        if (typeof data !== 'string') throw new TypeError('Expected UTF-8 text.');
        const flag = textOptions(typeof options === 'string' ? options : { encoding: 'utf8', ...options }, ['w', 'wx']);
        file('write', path, data, flag === 'wx');
    },
    mkdtempSync: prefix => file('mkdtemp', prefix),
};
export default fs;

const os = { homedir: () => file('home'), tmpdir: () => file('tmpdir') };

// Use the session's native separator, including for relative paths in a saved script.
function paths() {
    const sep = file('cwd').startsWith('/') ? '/' : '\\';
    return {
        sep,
        join(...parts) {
            if (parts.some(part => typeof part !== 'string')) throw new TypeError('Expected path strings.');
            const joined = parts.filter(Boolean).join(sep);
            return (sep === '/' ? joined : joined.replaceAll('/', sep)) || '.';
        },
    };
}

export function requireModule(specifier) {
    switch (specifier.replace(/^node:/, '')) {
        case 'fs': return fs;
        case 'os': return os;
        case 'path': return paths();
        default: throw new Error(`Unsupported module in the WebView Script Console: ${specifier}`);
    }
}
