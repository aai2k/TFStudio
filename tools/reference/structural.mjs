// Records what the JavaScript TFStudio's structural mutations do (proposeMutation, basinKick,
// pickAcceptedMove, metropolisAccept and temperatureAt of utils/synthesis/structuralOptimizer.js)
// for fixed seeds, into crates/tf-synth/tests/data/structural_mutations.json, so the Rust tests of
// tf-synth's `structural` module run without the JavaScript app.
//
//   node tools/reference/structural.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each case is one
// seeded random stream run through a fixed sequence of calls, so every draw has to be made in the
// same order for the layers, the ids and the accept rolls to come out the same.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-synth', 'tests', 'data', 'structural_mutations.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;
const {
    makeRng, proposeMutation, basinKick, pickAcceptedMove, metropolisAccept, temperatureAt, deepTemperature,
    MUTATION_KINDS,
} = await load('src/utils/synthesis/structuralOptimizer.js');

const layer = (id, material, thickness, locked = false) => ({ id, material, thickness, locked });
const STACKS = {
    five: [layer('a', 'A', 80), layer('b', 'B', 120), layer('c', 'A', 45), layer('d', 'B', 200, true), layer('e', 'A', 33)],
    one: [layer('x', 'A', 150)],
    eight: [
        layer('l1', 'A', 60), layer('l2', 'B', 15), layer('l3', 'A', 240), layer('l4', 'C', 90, true),
        layer('l5', 'B', 71), layer('l6', 'A', 12), layer('l7', 'C', 130), layer('l8', 'B', 55),
    ],
    locked: [layer('p', 'A', 100, true), layer('q', 'B', 100, true)],
    empty: [],
};
const POOL = ['A', 'B', 'C'];
const CONTEXTS = {
    all: { pool: POOL, dMin: 5, dMax: Infinity, addMaxNm: 200, jitterPct: 0.15, kinds: MUTATION_KINDS },
    bounded: { pool: POOL, dMin: 10, dMax: 250, addMaxNm: 500, jitterPct: 0.3, kinds: MUTATION_KINDS },
    shrink: { pool: POOL, dMin: 5, dMax: Infinity, addMaxNm: 200, jitterPct: 0.15, kinds: ['remove', 'merge', 'perturb'] },
    grow: { pool: ['B'], dMin: 20, dMax: 300, addMaxNm: 120, jitterPct: 0.05, kinds: ['add', 'split'] },
};

const plain = layers => layers.map(l => ({ id: l.id, material: l.material, thickness: l.thickness, locked: !!l.locked }));
const given = ctx => ({ ...ctx, dMax: Number.isFinite(ctx.dMax) ? ctx.dMax : null });

function runCase(stackName, contextName, seed) {
    const rng = makeRng(seed);
    const ctx = { ...CONTEXTS[contextName], pool: CONTEXTS[contextName].pool.map(id => ({ id, name: id })), rng };
    const steps = [];
    let work = STACKS[stackName];
    for (let i = 0; i < 6; i++) {
        const result = proposeMutation(work, ctx);
        steps.push({
            op: 'propose',
            layers: result ? plain(result.layers) : null,
            kind: result ? result.mutation.kind : null,
            inserted: result ? (result.mutation.insertMat ?? null) : null,
        });
        if (result) work = result.layers;
    }
    steps.push({ op: 'kick', layers: plain(basinKick(work, { ...ctx, maxKick: 3 })) });
    const merits = [0.8, 0.5, 1.4, 0.5];
    for (const temperature of [0, 0.02, 0.3]) {
        steps.push({ op: 'pick', old: 0.6, merits, temperature, index: pickAcceptedMove(0.6, merits, temperature, rng) });
    }
    for (const [mfNew, temperature] of [[0.7, 0.3], [0.61, 0.01], [0.5, 0], [NaN, 0.3]]) {
        steps.push({ op: 'metropolis', old: 0.6, new: Number.isFinite(mfNew) ? mfNew : null, temperature, accepted: metropolisAccept(0.6, mfNew, temperature, rng) });
    }
    return { stack: stackName, context: contextName, seed, steps, next: rng() };
}

const cases = [];
for (const [stackName] of Object.entries(STACKS)) {
    for (const contextName of Object.keys(CONTEXTS)) {
        for (const seed of [1, 2, 3, 7, 42, 2025]) cases.push(runCase(stackName, contextName, seed));
    }
}

const schedule = [0, 0.1, 0.5, 1, 1.5].map(fraction => ({
    fraction, start: 0.3, end: 0.0015, value: temperatureAt(fraction, 0.3, 0.0015),
}));
const deep = [0, 10, 40, 100].map(cycle => ({
    cycle, period: 80, start: 0.3, end: 0.0015, value: deepTemperature(cycle, 80, 0.3, 0.0015),
}));

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/structural.mjs from TFStudio ${jsVersion}: proposeMutation, basinKick, ` +
        'pickAcceptedMove, metropolisAccept, temperatureAt and deepTemperature of structuralOptimizer.js.',
    stacks: STACKS,
    contexts: Object.fromEntries(Object.entries(CONTEXTS).map(([name, ctx]) => [name, given(ctx)])),
    cases, schedule, deep,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${cases.length} cases, ${(text.length / 1024).toFixed(0)} KB, to ${OUT}`);
