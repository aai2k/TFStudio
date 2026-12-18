import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createPath } from './path.mjs';

const folders = { win32: 'C:\\Users\\测试\\Scripts', linux: '/home/σ/scripts', darwin: '/Users/σ/scripts' };

for (const [platform, cwd] of Object.entries(folders)) {
    test(platform + ' path operations match Node in the script folder', () => {
        const api = createPath(platform, cwd);
        const node = platform === 'win32' ? path.win32 : path.posix;
        assert.equal(api.sep, node.sep);
        assert.equal(api.delimiter, node.delimiter);
        assert.equal(api.resolve(), cwd);
        assert.equal(api.win32.posix, api.posix);
        assert.equal(api.posix.win32, api.win32);

        const names = ['', '..', 'a//b/../', 'folder/.env', 'λ/光.csv', 'x.tfs.tmp', '/tmp', 'a\\b'];
        if (platform === 'win32') names.push('C:relative', 'C:\\', '\\rooted', 'D:/foo', '\\\\host\\share\\dir');
        for (const name of names) {
            for (const method of ['normalize', 'isAbsolute', 'dirname', 'basename', 'extname', 'parse']) {
                assert.deepEqual(api[method](name), node[method](name), method + ' ' + name);
            }
            assert.equal(api.format(api.parse(name)), node.format(node.parse(name)));
            assert.equal(api.basename(name, '.csv'), node.basename(name, '.csv'));
            assert.equal(api.join(name, '..', 'other'), node.join(name, '..', 'other'));
            assert.equal(api.resolve(name), node.resolve(cwd, name));
            assert.equal(api.relative('out', name), node.relative(node.resolve(cwd, 'out'), node.resolve(cwd, name)));
        }
        assert.throws(() => api.join('folder', 1), TypeError);
        assert.throws(() => api.resolve(null), TypeError);
    });
}

test('Windows path variants preserve UNC shares and use independent working folders', () => {
    const first = createPath('win32', folders.win32);
    const share = '\\\\host\\share\\folder';
    const second = createPath('win32', share);
    assert.equal(first.posix.resolve('file'), '/Users/测试/Scripts/file');
    assert.equal(first.resolve('..', 'a'), path.win32.resolve(folders.win32, '..', 'a'));
    assert.equal(second.resolve('..', 'a'), path.win32.resolve(share, '..', 'a'));
    assert.equal(second.join('//host', 'share'), '\\\\host\\share\\');
    assert.equal(second.toNamespacedPath('a'), path.win32.toNamespacedPath(share + '\\a'));
    assert.equal(first.win32.normalize('./C:foo'), '.\\C:foo');
    assert.equal(first.win32.join('folder', '..', 'D:', 'data'), '.\\D:\\data');
    assert.equal(first.format({ dir: 'folder', name: 'data', ext: 'csv' }), 'folder\\data.csv');
});
