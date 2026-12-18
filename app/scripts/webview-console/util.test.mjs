import assert from 'node:assert/strict';
import { test } from 'node:test';
import node from 'node:util';
import { format, inspect, util } from './util.mjs';

test('console arguments and placeholders match Node', () => {
    const sample = { R: 0.125, layer: { name: 'SiO2' } };
    for (const args of [
        [], ['%%'], ['%s %d %% %i %f', 'R', 12.5, '7 layers', '1.46 nm'],
        ['%j %o %O', sample, [1, 2], sample],
        ['λ = %d', 550, 'nm', sample], ['%c%s %s', 'color: gray', 'only one'],
        [new Float64Array([0.25, 0.5]), new Set(['A', 'B']), 5n, null, -0],
    ]) assert.equal(format(...args), node.format(...args));
});

test('nested TFStudio display strings and circular objects match Node', () => {
    const film = { [node.inspect.custom]() { return 'SiO2 (90 nm)'; } };
    const result = { film, layers: [film] };
    result.self = result;
    assert.equal(inspect.custom, node.inspect.custom);
    assert.equal(format(film), 'SiO2 (90 nm)');
    assert.equal(inspect(result), node.inspect(result));
    assert.equal(format('%j', result), '[Circular]');
    const options = { depth: 0, sorted: true };
    assert.equal(util.formatWithOptions(options, result), node.formatWithOptions(options, result));
});

test('util exposes worker text codecs and strips terminal escapes', () => {
    const text = 'λ 光';
    assert.equal(new util.TextDecoder().decode(new util.TextEncoder().encode(text)), text);
    assert.equal(util.stripVTControlCharacters('\x1b[32mOK\x1b[0m'), 'OK');
});

test('promisify forwards the receiver and propagates errors', async () => {
    const read = util.promisify(function (index, done) { done(null, this[index]); });
    assert.equal(await read.call([400, 550], 1), 550);
    assert.equal(util.promisify(read), read);
    const error = new Error('read failed');
    await assert.rejects(util.promisify(done => done(error))(), error);
    await assert.rejects(util.promisify(() => { throw error; })(), error);
    const custom = async () => 550;
    const fn = Object.assign(() => {}, { [node.promisify.custom]: custom });
    assert.equal(util.promisify(fn), custom);
    assert.throws(() => util.promisify(null), TypeError);
});
