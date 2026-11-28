// Records what the JavaScript TFStudio's deep synthesis computes at each step of its method, into
// crates/tf-synth/tests/data/deep.json: the merit and refinement of a stack, the target points and
// the comb, the forced steps and their minima, the needle scan and the best thickness of a needle,
// the moves a seeded stream draws and what each destroys, and a whole short run. The Rust tests of
// tf-synth's `deep` module read that file, so they run without the JavaScript app.
//
//   node tools/reference/deep.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. A number that is
// not finite is written as null.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-synth', 'tests', 'data', 'deep.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { shimBrowserGlobals } = await load('tests/_uiShim.mjs');
shimBrowserGlobals();
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { makeOperand } = await load('src/utils/physics/optimizer.js');
const { getMaterial } = await load('src/utils/materials/materialDatabase.js');
const { planRun } = await load('src/utils/synthesis/deepSynthesis/settings.js');
const { prepareRun } = await load('src/utils/synthesis/deepSynthesis/setup.js');
const { runDeepSynthesisOnDesign } = await load('src/utils/synthesis/deepSynthesis/runOnDesign.js');
const { targetPoints, passIndices, passRuns } = await load('src/utils/synthesis/deepSynthesis/points.js');
const { combApplies, combPeriods, combSeeds, buildSeed } = await load('src/utils/synthesis/deepSynthesis/comb.js');
const { forcedSteps, nextMinimum, stepStart } = await load('src/utils/synthesis/deepSynthesis/steps.js');
const { scanWindow, insertOptimal, floorHeld } = await load('src/utils/synthesis/deepSynthesis/needleHelpers.js');
const { drawMove, destroy, dropLayers } = await load('src/utils/synthesis/deepSynthesis/moves.js');
const { makeRng } = await load('src/utils/synthesis/structuralOptimizer.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const row = (id, type, fields = {}) => makeOperand({ id, type, enabled: true, ...fields });
const POOL = ['TiO2', 'SiO2', 'MgF2'].map(id => ({ id, name: id, mat: getMaterial(id) }));
const layersOf = layers => layers.map(l => [l.material, num(l.thickness)]);
const asLayers = pairs => pairs.map(([material, thickness]) => ({ material, thickness }));

const baseDesign = frontLayers => ({
    incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
    surfaceMode: 'front_only', mfEvalMode: 'side', referenceWavelength: 550, backLayers: [],
    frontLayers: frontLayers.map(([material, thickness], i) => ({ id: `L${i}`, material, thickness, locked: false })),
});

const ROWS = {
    ar: [row('rav', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0, weight: 1 })],
    bandpass: [
        row('s1', 'TAV', { lambdaStart: 500, lambdaEnd: 560, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('p1', 'TAV', { lambdaStart: 575, lambdaEnd: 585, aoi: 0, pol: 'avg', target: 1, weight: 1 }),
        row('s2', 'TAV', { lambdaStart: 600, lambdaEnd: 640, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('p2', 'TAV', { lambdaStart: 655, lambdaEnd: 665, aoi: 0, pol: 'avg', target: 1, weight: 1 }),
        row('s3', 'TAV', { lambdaStart: 680, lambdaEnd: 720, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
    ],
};

const CASES = [
    { name: 'ar-sio2', rows: 'ar', layers: [['SiO2', 100]], dMin: 10, maxLayers: 6 },
    { name: 'ar-six', rows: 'ar', layers: [['TiO2', 60], ['SiO2', 90], ['TiO2', 40], ['SiO2', 70], ['TiO2', 55], ['SiO2', 85]], dMin: 10, maxLayers: 10 },
    { name: 'bandpass-empty', rows: 'bandpass', layers: [], dMin: 20, maxLayers: 12 },
];

const quiet = fn => {
    const log = console.log, error = console.error;
    console.log = () => {}; console.error = () => {};
    try { return fn(); } finally { console.log = log; console.error = error; }
};

const siteOf = c => (c.layer >= 0 ? { layer: c.layer, frac: num(c.frac) } : { gap: c.pos });

function stepRecord(ev, layers) {
    return forcedSteps(layers, ev.pool, { outer: true }).map((step) => {
        const min = nextMinimum(ev, layers, step, stepStart(ev, layers, step));
        return { step: { k: step.k, pos: step.pos, material: step.material }, minimum: min && { thickness: num(min.thickness), mf: num(min.mf) } };
    });
}

function scanRecord(ev, layers) {
    const all = scanWindow(ev, layers, { max: 12 });
    const minima = scanWindow(ev, layers, { max: 12, minima: true });
    const show = list => list.map(c => ({ site: siteOf(c), material: c.material, p: num(c.P) }));
    const first = minima[0] ?? all[0];
    const mf0 = ev.mf(layers);
    const inserted = first ? insertOptimal(ev, layers, first, mf0) : null;
    return { all: show(all), minima: show(minima), inserted: inserted && layersOf(inserted) };
}

function pointsRecord(ev) {
    const { points, allPassStop } = targetPoints(ev);
    const pass = passIndices(points);
    const applies = combApplies(ev);
    const seeds = applies.on ? combSeeds(ev, applies.points, applies.passRuns) : [];
    return {
        count: points.length, allPassStop, pass: pass.length, passRuns: passRuns(points, allPassStop),
        first: points.slice(0, 4).map(p => ({ lam: num(p.lam), aoi: num(p.aoi), n0: num(p.n0), weight: num(p.weight), kind: p.kind })),
        sumWeight: num(points.reduce((s, p) => s + p.weight, 0)),
        comb: { on: applies.on, why: applies.why, passRuns: applies.passRuns },
        seedCount: seeds.length,
        seeds: seeds.slice(0, 10).map(s => ({
            cavity: s.cavity, reflector: s.reflector, count: s.count, ends: s.ends,
            reflectorNm: num(s.reflectorNm), dc: num(s.dc), built: layersOf(buildSeed(s)).length,
        })),
    };
}

function movesRecord(ev, layers, seed) {
    const rng = makeRng(seed);
    const { points } = targetPoints(ev);
    const pass = passIndices(points);
    const bound = floorHeld(ev, layers);
    const thick = dropLayers(ev, layers, points, pass);
    const ctx = {
        ev, layers, bound, thick, points, pass,
        weights: { destroy: [1, 1, 1, 1, 1], repair: [1, 1, 1] }, okRepair: [true, ev.floor > 0, true],
    };
    const out = [];
    for (let i = 0; i < 14; i++) {
        const m = drawMove(rng, ctx);
        if (!m) { out.push(null); continue; }
        const d = destroy(ev, layers, m, { bound, points });
        out.push({
            move: { destroy: m.destroy, repair: m.repair, w: m.w, k0: m.k0, mat: m.mat, count: m.count, layer: m.layer, point: m.point, spacer: m.spacer },
            destroyed: { layers: layersOf(d.layers), k0: d.k0, k1: d.k1 },
        });
    }
    return { seed, bound, thick, passIndices: pass, moves: out, next: num(rng()) };
}

function caseRecord(spec) {
    const design = baseDesign(spec.layers);
    const rows = ROWS[spec.rows];
    const plan = planRun({ pool: POOL, dMin: spec.dMin, maxLayers: spec.maxLayers, seed: 7, threads: 1 });
    const prep = prepareRun(design, rows, plan);
    if (prep.failed) throw new Error(`${spec.name}: ${prep.failed}`);
    const { ev } = prep;
    const layers = asLayers(spec.layers);
    const probe = layers.length ? layers : asLayers([['SiO2', 100]]);
    const refined = quiet(() => ev.refine(probe));
    const record = {
        name: spec.name, rows: spec.rows, layers: spec.layers, dMin: spec.dMin, maxLayers: spec.maxLayers,
        lamMin: num(ev.lamMin), lamMax: num(ev.lamMax), lamRef: num(ev.lamRef), lambdaCount: ev.lambdas.length,
        incident: ev.incident, parts: prep.parts,
        mf: num(ev.mf(probe)), grad: ev.grad(probe).map(num),
        refined: { layers: layersOf(refined.layers), mf: num(refined.mf), iters: refined.iters },
        points: pointsRecord(ev),
        steps: stepRecord(ev, probe),
        scan: scanRecord(ev, probe),
    };
    if (spec.layers.length >= 4) record.moves = movesRecord(ev, layers, 5);
    return record;
}

async function runRecord(name, rows, layers, dMin, maxLayers, search) {
    const design = baseDesign(layers);
    const result = await quiet(() => runDeepSynthesisOnDesign(design, ROWS[rows], {
        pool: POOL, dMin, maxLayers, seed: 7, threads: 1, method: { search },
    }));
    return {
        name, rows, layers, dMin, maxLayers, search, completed: result.completed, stopReason: result.stopReason,
        mf: num(result.mf), count: result.layers ? result.layers.length : null,
        layersOut: result.layers ? layersOf(result.layers) : null,
        start: result.start && {
            kind: result.start.kind, mf: num(result.start.mf), n: result.start.n, steps: result.start.steps,
            reason: result.start.reason, comb: result.start.comb && { mf: num(result.start.comb.mf), n: result.start.comb.n },
            trimmedFrom: result.start.trimmedFrom,
        },
        search: result.search && { rounds: result.search.rounds, accepted: result.search.accepted, repeats: result.search.repeats },
        parts: result.parts,
    };
}

const cases = CASES.map(caseRecord);
const runs = [
    await runRecord('ar-from-nothing', 'ar', [], 10, 6, { rounds: 3, children: 4 }),
    await runRecord('ar-refine-sio2', 'ar', [['SiO2', 100]], 10, 5, { rounds: 3, children: 4 }),
    await runRecord('bandpass-from-nothing', 'bandpass', [], 20, 12, { rounds: 3, children: 4 }),
];

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ jsVersion, cases, runs }, null, 1) + '\n');
console.log(`wrote ${OUT}`);
