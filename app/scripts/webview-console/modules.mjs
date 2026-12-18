function missing(id, parent) {
    return Object.assign(new Error(`Cannot find module '${id}' from '${parent}'`), { code: 'MODULE_NOT_FOUND' });
}

function unsupported(id) {
    return new Error('Unsupported module in the WebView Script Console: ' + id);
}

function source(fs, file) {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function readJson(fs, file) {
    const text = source(fs, file);
    try { return JSON.parse(text); }
    catch (error) { throw new SyntaxError(`${file}: ${error.message}`); }
}

// One cache per script run. Helpers share the worker's globals and file permissions.
class Loader {
    cache = Object.create(null);

    constructor({ fs, path, builtins, builtinNames }) {
        this.fs = fs;
        this.path = path;
        this.builtins = builtins;
        this.reserved = new Set(builtinNames);
    }

    stat(file) {
        return this.fs.statSync(file, { throwIfNoEntry: false });
    }

    file(base, extensions = ['', '.js', '.json']) {
        const ext = extensions.find(suffix => this.stat(base + suffix)?.isFile());
        if (ext !== undefined) return base + ext;
    }

    index(dir) {
        return this.file(this.path.join(dir, 'index'), ['.js', '.json']);
    }

    directory(dir) {
        const manifest = this.path.join(dir, 'package.json');
        if (!this.stat(manifest)?.isFile()) return this.index(dir);
        const pkg = readJson(this.fs, manifest);
        if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new TypeError(`Invalid ${manifest}`);
        if (pkg.exports != null) throw unsupported(`${manifest} (package exports)`);
        const file = pkg.main == null || pkg.main === '' ? this.index(dir) : this.main(dir, pkg.main, manifest);
        if (pkg.type === 'module' && file?.endsWith('.js')) throw unsupported(`${file} (ES module)`);
        return file;
    }

    main(dir, main, manifest) {
        if (typeof main !== 'string') throw new TypeError(`Invalid main in ${manifest}`);
        const target = this.path.resolve(dir, main);
        const file = this.file(target) || this.index(target);
        if (!file) throw missing(main, manifest);
        return file;
    }

    lookup(base, id) {
        const target = this.path.resolve(base, id);
        // A trailing separator or a final "." or ".." requests a directory.
        const file = /(?:^|[\\/])\.{0,2}$/.test(id) ? undefined : this.file(target);
        if (file) return file;
        if (this.stat(target)?.isDirectory()) return this.directory(target);
    }

    find(id, dir) {
        const path = this.path;
        if (path.isAbsolute(id) || /^\.{1,2}(?:[\\/]|$)/.test(id)) return this.lookup(dir, id);
        if (id.includes(':')) throw unsupported(id);
        while (true) {
            if (path.basename(dir) !== 'node_modules') {
                const file = this.lookup(path.join(dir, 'node_modules'), id);
                if (file) return file;
            }
            const next = path.dirname(dir);
            if (next === dir) return;
            dir = next;
        }
    }

    resolve(id, parent) {
        if (typeof id !== 'string' || !id) throw new TypeError('Expected a non-empty module name.');
        if (this.builtins.has(id.replace(/^node:/, ''))) return id;
        if (id.startsWith('node:') || this.reserved.has(id)) throw unsupported(id);
        const file = this.find(id, this.path.dirname(parent));
        if (!file) throw missing(id, parent);
        return file;
    }

    load(file) {
        const name = file.replace(/^node:/, '');
        if (this.builtins.has(name)) return this.builtins.get(name);
        if (this.cache[file]) return this.cache[file].exports;
        const ext = this.path.extname(file);
        if (!['.js', '.cjs', '.json'].includes(ext)) throw unsupported(file);
        const dir = this.path.dirname(file);
        const require = this.forFile(file);
        const module = { id: file, filename: file, path: dir, exports: {}, loaded: false, require };
        // A circular import must see partial exports. A failed import can be retried.
        this.cache[file] = module;
        try {
            if (ext === '.json') module.exports = readJson(this.fs, file);
            else {
                const text = source(this.fs, file).replace(/^#!.*/, '');
                const run = new Function('exports', 'require', 'module', '__filename', '__dirname',
                    `${text}\n//# sourceURL=${encodeURI(file)}`);
                run.call(module.exports, module.exports, require, module, file, dir);
            }
            module.loaded = true;
            return module.exports;
        } catch (error) {
            delete this.cache[file];
            throw error;
        }
    }

    forFile(parent) {
        // Avoid synchronous trips to Rust for each repeated require in a loop.
        const paths = new Map();
        const resolve = id => {
            if (!paths.has(id)) paths.set(id, this.resolve(id, parent));
            return paths.get(id);
        };
        return Object.assign(id => this.load(resolve(id)), { resolve, cache: this.cache });
    }
}

export function createRequire(options) {
    return new Loader(options).forFile(options.filename);
}
