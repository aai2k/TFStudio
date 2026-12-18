import assert from 'node:assert/strict';
import fs from 'node:fs';
import { builtinModules, createRequire as nativeRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from './modules.mjs';
import { createPath } from './path.mjs';

function fixture(t, files) {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'tfstudio-cjs-'));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    for (const [file, text] of Object.entries(files)) {
        const name = path.join(root, file);
        fs.mkdirSync(path.dirname(name), { recursive: true });
        fs.writeFileSync(name, text);
    }
    const filename = path.join(root, 'run.js');
    const paths = createPath(process.platform, root);
    const builtins = new Map([['fs', fs], ['path', paths]]);
    const run = () => createRequire({ fs, path: paths, filename, builtins, builtinNames: builtinModules });
    return { require: run(), native: nativeRequire(filename), run, root };
}

test('local CommonJS and JSON use the calling module folder and Node file precedence', t => {
    const { require, native, root } = fixture(t, {
        'helpers/glass.cjs': `#!/usr/bin/env node
            const data = module.require('../glass');
            module.exports = [__dirname, __filename, this === exports, data, require('./thickness'),
                require('path').basename(require.resolve('../glass')), require('fs') === require('node:fs')];`,
        'glass.json': '\uFEFF{"material":"SiO2"}',
        'helpers/thickness.js': '\uFEFFexports.nm = 96;',
        'helpers/thickness.json': '{"nm":36}',
        'helpers/index.json': '[1, 2]',
    });
    for (const id of ['./helpers/glass.cjs', path.join(root, 'helpers/glass.cjs'), './helpers/', './glass']) {
        assert.equal(require.resolve(id), native.resolve(id));
        assert.deepEqual(require(id), native(id));
    }
    for (const id of ['path', 'node:path']) assert.equal(require.resolve(id), native.resolve(id));
});

test('packages can load their nested dependencies or walk up to the nearest node_modules', t => {
    const { require, native } = fixture(t, {
        'node_modules/@lab/stack/package.json': '{"main":"lib"}',
        'node_modules/@lab/stack/lib/index.js': "module.exports = [require('inner'), require('outer')];",
        'node_modules/@lab/stack/node_modules/inner/index.js': "module.exports = 'local';",
        'node_modules/inner/index.js': "module.exports = 'other';",
        'node_modules/outer/package.json': '{"main":"value.cjs"}',
        'node_modules/outer/value.cjs': 'module.exports = 42;',
    });
    assert.equal(require.resolve('@lab/stack'), native.resolve('@lab/stack'));
    assert.deepEqual(require('@lab/stack'), native('@lab/stack'));
    assert.equal(require('outer/value.cjs'), native('outer/value.cjs'));
});

test('cycles see partial exports, failed imports are evicted and each run starts fresh', t => {
    const { require, native, run, root } = fixture(t, {
        'a.js': "exports.ready = false; exports.first = require('./b'); exports.ready = true;",
        'b.js': "module.exports = require('./a').ready;",
        'bad.js': "throw Error('failed');",
    });
    assert.deepEqual(require('./a'), native('./a'));
    assert.equal(require('./a'), require('./a.js'));
    assert.equal(require.cache[require.resolve('./a')].loaded, true);
    assert.notEqual(require('./a'), run()('./a'));
    assert.throws(() => require('./bad'), /failed/);
    fs.writeFileSync(path.join(root, 'bad.js'), 'module.exports = 7;');
    assert.equal(require('./bad'), 7);
});

test('missing files, unsupported builtins and non-JavaScript formats fail explicitly', t => {
    const { require } = fixture(t, {
        'node_modules/child_process/index.js': 'module.exports = 7;',
        'sample.node': 'module.exports = 7;',
        'sample.txt': 'module.exports = 7;',
        'sample.mjs': 'module.exports = 7;',
        'bad.json': 'module.exports = 7;',
    });
    for (const id of ['node:missing', 'child_process', './sample.node', './sample.txt', './sample.mjs', 'https://x/y.js']) {
        assert.throws(() => require(id), /Unsupported module/);
    }
    assert.throws(() => require('./bad.json'), SyntaxError);
    assert.throws(() => require('./missing'), { code: 'MODULE_NOT_FOUND' });
});

test('bad package metadata and broken entry points never load a fallback index', t => {
    const { require } = fixture(t, {
        'node_modules/invalid/package.json': '{',
        'node_modules/invalid/index.js': 'module.exports = 1;',
        'node_modules/array/package.json': '[]',
        'node_modules/array/index.js': 'module.exports = 1;',
        'node_modules/broken/package.json': '{"main":"missing.js"}',
        'node_modules/broken/index.js': 'module.exports = 2;',
        'node_modules/modern/package.json': '{"exports":"./main.js"}',
        'node_modules/modern/index.js': 'module.exports = 3;',
        'node_modules/esm/package.json': '{"type":"module"}',
        'node_modules/esm/index.js': 'module.exports = 4;',
    });
    assert.throws(() => require('invalid'), /package\.json/);
    assert.throws(() => require('array'), /package\.json/);
    assert.throws(() => require('broken'), /missing\.js/);
    assert.throws(() => require('modern'), /package exports/);
    assert.throws(() => require('esm'), /ES module/);
});
