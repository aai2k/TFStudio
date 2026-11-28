// Records what the JavaScript TFStudio's optimizer benchmark does in the cells it runs with its
// own synthesis, into crates/tf-synth/tests/data/benchmark.json: the needle and gradual evolution
// loop of the benchmark (runSynth), with and without the consolidation and a minimum-thickness
// row, and the ranking of the quarter- and half-wave seeds (runSeed). The refinement and
// Structural cells run the windows' own runs, which refine.mjs, run.mjs and structural.mjs record.
// The Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/benchmark.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each run has no
// time limit, so the step limit ends it and the run does not depend on the speed of the machine.
// A number that is not finite is written as null.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-synth', 'tests', 'data', 'benchmark.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { shimBrowserGlobals } = await load('tests/_uiShim.mjs');
shimBrowserGlobals();
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { getMaterial } = await load('src/utils/materials/materialDatabase.js');
const { generateARSeeds } = await load('src/utils/synthesis/seedGenerator.js');
const bench = await load('src/utils/benchmark/optimizerBenchmark.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const layersOf = layers => (layers ?? []).map(l => [l.material, num(l.thickness), !!l.locked]);
const NO_LIMIT_MS = 1e12;

// The cells: a case, the loop, the seed it starts from, the floor, the inner engine and the step
// limit, and whether the result is consolidated or a minimum-thickness row is added. Needle runs
// on the case's rows alone and from the thick seed; gradual evolution keeps the row and starts
// from the thin seed; both as runJob gives them. Each cell is one the JavaScript app repeats to
// 1e-11 when the first start thickness moves by one unit in the last place. Not every cell does:
// gradual evolution of the beam splitter with Newton-CG moves by 3e-7 at its third new best and
// by 6e-3 at its fourth under that nudge, so no other program can be held to it there.
const SYNTH = [
    { name: 'needle-otf4', caseId: 'otf4', forced: false, dMin: 1, engine: 'dls', maxSteps: 4 },
    { name: 'needle-shortpass', caseId: 'shortpass', forced: false, dMin: 40, engine: 'cg', maxSteps: 3 },
    { name: 'needle-bs-cons', caseId: 'bs', forced: false, dMin: 1, engine: 'newton', maxSteps: 3, consolidate: true },
    { name: 'ge-bbar', caseId: 'bbar', forced: true, dMin: 1, engine: 'dls', maxSteps: 8 },
    { name: 'ge-bbar1l', caseId: 'bbar1l', forced: true, dMin: 40, engine: 'sqp', maxSteps: 8 },
    { name: 'ge-shortpass-mnt', caseId: 'shortpass', forced: true, dMin: 1, mnt: 40, engine: 'dls', maxSteps: 6 },
    { name: 'ge-shortpass', caseId: 'shortpass', forced: true, dMin: 1, engine: 'newton-cg', maxSteps: 6 },
    { name: 'ge-bs-cons', caseId: 'bs', forced: true, dMin: 1, engine: 'newton', maxSteps: 6, consolidate: true },
];

const SEED = [
    { name: 'seed-bbar', caseId: 'bbar', dMin: 1, engine: 'dls' },
    { name: 'seed-bbar1l-mnt', caseId: 'bbar1l', dMin: 1, mnt: 40, engine: 'sqp' },
];

const SYNTH_CFG = { maxLayers: 45, innerIter: 40 };

function opsOf(c, cell) {
    return cell.mnt ? [...c.ops, bench.mntOperand(cell.mnt)] : c.ops;
}

function synthRun(cell) {
    const c = bench.caseById(cell.caseId);
    const start = cell.forced ? c.thin() : c.thick();
    const ops = cell.forced ? opsOf(c, cell) : c.ops;
    const dMin = cell.mnt && cell.forced ? Math.max(cell.dMin, cell.mnt) : cell.dMin;
    const cfg = {
        ...SYNTH_CFG, budgetMs: NO_LIMIT_MS, maxSteps: cell.maxSteps, engine: cell.engine,
        consolidate: !!cell.consolidate, consolidateTol: 0.05,
    };
    const ticks = [];
    const result = bench.runSynth(cell.forced, start, ops, dMin, getMaterial, cfg, tick => {
        ticks.push({ mf: num(tick.mf), layers: tick.layers, steps: tick.steps });
    });
    return {
        name: cell.name, forced: cell.forced, start, ops, pool: bench.POOL_IDS, dMin, cfg,
        ticks,
        mf: num(result.mf), layers: result.layers, steps: result.steps,
        front: layersOf(result.design.frontLayers),
        opticalMf: num(bench.opticalMF(result.design, c.ops, getMaterial)),
    };
}

// The seeds runSeed refines: generateARSeeds on the pool at the centre of the case's bands, with
// the media of the case's designs.
function seedsOf(c, maxLayers) {
    let lo = Infinity, hi = -Infinity;
    for (const o of c.ops) {
        if (Number.isFinite(o.lambdaStart)) lo = Math.min(lo, o.lambdaStart);
        if (Number.isFinite(o.lambdaEnd)) hi = Math.max(hi, o.lambdaEnd);
    }
    const lambda0 = Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : 550;
    const media = { ...c.thin(), frontLayers: [], backLayers: [], referenceWavelength: lambda0 };
    const pool = bench.makePool(getMaterial);
    return generateARSeeds({ pool, lambda0, baseDesign: media, maxLayers }).map(s => s.design);
}

function seedRun(cell) {
    const c = bench.caseById(cell.caseId);
    const ops = opsOf(c, cell);
    const dMin = cell.mnt ? Math.max(cell.dMin, cell.mnt) : cell.dMin;
    const cfg = { ...SYNTH_CFG, engine: cell.engine };
    const result = bench.runSeed(c, ops, dMin, getMaterial, cfg);
    return {
        name: cell.name, ops, dMin, cfg,
        iterations: Math.max(200, cfg.innerIter),
        seeds: seedsOf(c, cfg.maxLayers),
        mf: num(result.mf), layers: result.layers,
        front: layersOf(result.design.frontLayers),
    };
}

const synth = [];
for (const cell of SYNTH) {
    const t0 = Date.now();
    const run = synthRun(cell);
    synth.push(run);
    console.log(`  ${cell.name}: mf ${run.mf} ${run.layers} layers ${run.steps} steps ${run.ticks.length} ticks, ` +
        `${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const seed = [];
for (const cell of SEED) {
    const t0 = Date.now();
    const run = seedRun(cell);
    seed.push(run);
    console.log(`  ${cell.name}: mf ${run.mf} ${run.layers} layers of ${run.seeds.length} seeds, ` +
        `${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/benchmark.mjs from TFStudio ${jsVersion}: runSynth and runSeed of ` +
        'src/utils/benchmark/optimizerBenchmark.js on cases of its BENCH_CASES, with no time limit.',
    synth, seed,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${synth.length + seed.length} runs`);
