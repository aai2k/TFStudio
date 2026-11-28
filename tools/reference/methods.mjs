// Records what the JavaScript TFStudio's other refinement methods do on the designs of its
// fixture corpus, into crates/tf-refine/tests/data/methods.json: Newton, trust-region Newton,
// Newton-CG, SQP, conjugate gradients, differential evolution and simulated annealing, each
// from the engine's start: the merit after every step, and the thicknesses and merit it ends at.
// The Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/methods.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Designs are
// loaded as refine.mjs loads them; one lit by a cone of angles is left out, and environments are
// dropped. An engine is built with the options the Refinement window gives it (the iteration
// cap of its method, persistent conjugate gradients, the half-wave first probe) and a run is the
// loop of the window: step until the engine has converged or a budget of steps is used, then
// restore the best point. Differential evolution and simulated annealing take the seed SEED,
// which their generator replays. A number that is not finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-refine', 'tests', 'data', 'methods.json');
const SEED = 12345;

// Steps of each method, and the iteration cap the window gives it (refinement/methods.js).
const METHODS = {
    newton: { budget: 12, maxIter: 200 },
    'trust-region': { budget: 12, maxIter: 200 },
    'newton-cg': { budget: 10, maxIter: 200 },
    sqp: { budget: 12, maxIter: 200 },
    cg: { budget: 12, maxIter: 600 },
    // Conjugate gradients as the syntheses run them: not persistent, the long first probe.
    'cg-plain': { engine: 'cg', budget: 12, maxIter: 600, plain: true },
    de: { budget: 6, maxIter: 250 },
    sa: { budget: 10, maxIter: 400 },
};

// The methods that cost most per step (a population, a sweep of moves, a gradient per product)
// are run on designs of at most this many free layers, so the tests that replay them stay short.
const MOST_FREE_FOR_COSTLY = 11;
const COSTLY = new Set(['de', 'sa', 'newton-cg']);

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { makeOperand, makeConeSpec, coneIsActive } = await load('src/utils/physics/optimizer.js');
const { makeEngine } = await load('src/utils/optimizers/index.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const row = (id, type, fields = {}) => makeOperand({ id, type, ...fields });

const LISTS = {
    ar: [
        row('rav0', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('rav30', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 30, pol: 'avg', target: 0, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 10, weight: 1e-3 }),
        row('tt', 'TT', { target: 900, cmp: 'le', weight: 1e-4 }),
    ],
    flat: [
        row('tgt', 'TGT', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0.9, weight: 1 }),
        row('rgt', 'RGT', { lambdaStart: 450, lambdaEnd: 650, aoi: 20, pol: 'p', target: 0.08, targetEnd: 0.03, rampPoints: 21, weight: 2 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 8, weight: 1e-3 }),
    ],
    // A thickness limit that holds a layer, for the methods that treat the limits as a box.
    limits: [
        row('rav0', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 25, weight: 1 }),
        row('mxt', 'MXT', { lambdaStart: 1, lambdaEnd: 99, target: 140, weight: 1 }),
    ],
    worst: [
        row('tmn', 'TMN', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.95, weight: 1 }),
        row('rmx', 'RMX', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.02, weight: 1 }),
        row('tav', 'TAV', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.97, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 8, weight: 1e-3 }),
    ],
};

const VARIANTS = [
    ['front_only', 'side'], ['front_only', 'total'], ['back_only', 'side'], ['back_only', 'total'],
    ['symmetric', 'side'], ['both_independent', 'side'],
];
const VARIANT_DESIGNS = ['operand-families', 'builtin-bare-ids-qw-mirror', 'absorbing-substrate-both-sides-total'];

function variantOf(design, surfaceMode, mfEvalMode) {
    const d = structuredClone(design);
    d.surfaceMode = surfaceMode;
    d.mfEvalMode = mfEvalMode;
    if (!d.backLayers?.length) {
        d.backLayers = [...d.frontLayers].reverse().map((layer, i) => ({
            ...layer, id: `back-${i}`, thickness: Math.round((layer.thickness * 1.1 + 5) * 10) / 10, locked: false,
        }));
    }
    return d;
}

function refine(method, rows, design) {
    const { budget, maxIter, plain, engine: engineName = method } = METHODS[method];
    const resolveMat = designMaterialLookup(design);
    let engine;
    try {
        engine = makeEngine(engineName, rows, design, resolveMat, {
            maxIter, persistent: !plain, halfWaveProbe: !plain, ...(method === 'de' || method === 'sa' ? { seed: SEED } : {}),
        });
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    const start = engine.thicknesses.slice();
    const free = start.map((_, i) => i).filter(i => !engine.lockedMask[i]);
    const trajectory = [engine.mf];
    try {
        for (let i = 0; i < budget && !engine.isConverged(); i++) {
            engine.step();
            trajectory.push(engine.mf);
        }
        engine.restoreBest();
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    return {
        start,
        free,
        trajectory: trajectory.map(num),
        thicknesses: engine.thicknesses.map(num),
        merit: num(engine.mfBest),
        iterations: engine.iter,
        converged: engine.isConverged(),
        stoppedBy: engine.convergedBy ?? null,
    };
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const designs = [];
let nRuns = 0;
for (const name of Object.keys(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-methods-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const ids = Object.keys(started.store);
        const design = withHerpinRecords(started.store[ids[0]]);
        if (unresolvedMaterials(design).length) { console.log(`  ${name}: unresolved materials`); continue; }
        if (coneIsActive(makeConeSpec(design.cone || {}))) { console.log(`  ${name}: lit by a cone, left out`); continue; }
        delete design.environments;
        const own = Array.isArray(design.meritOperands) ? design.meritOperands : [];
        const variants = [[design.surfaceMode ?? 'front_only', design.mfEvalMode ?? 'side', design]];
        if (VARIANT_DESIGNS.includes(name)) {
            for (const [surfaceMode, mfEvalMode] of VARIANTS) {
                variants.push([surfaceMode, mfEvalMode, variantOf(design, surfaceMode, mfEvalMode)]);
            }
        }
        const runs = [];
        for (const [surfaceMode, mfEvalMode, d] of variants) {
            const asStored = d === design;
            for (const [list, rows] of [['own', own], ...Object.entries(LISTS)]) {
                if (!rows.length || (list === 'own' && !asStored)) continue;
                // The designs that vary the surface mode are run with one list, and the lists
                // of limits and worst cases on those designs as they are stored.
                if (!asStored && list !== 'ar') continue;
                if (asStored && ['limits', 'worst'].includes(list) && !VARIANT_DESIGNS.includes(name)) continue;
                for (const method of Object.keys(METHODS)) {
                    if (COSTLY.has(method) && d.frontLayers.length + (d.backLayers?.length ?? 0) > MOST_FREE_FOR_COSTLY) continue;
                    const run = {
                        method, list, surfaceMode, mfEvalMode,
                        backLayers: (d.backLayers ?? []).map(l => ({ material: l.material, thickness: l.thickness, locked: !!l.locked })),
                        ...refine(method, rows, d),
                    };
                    if (list === 'own') run.rows = rows;
                    runs.push(run);
                    nRuns++;
                }
            }
        }
        designs.push({ name, runs });
        const done = runs.filter(r => !r.error);
        console.log(`  ${name}: ${runs.length} runs, ${done.length} refined`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const text = JSON.stringify({
    source: `Written by tools/reference/methods.mjs from TFStudio ${jsVersion}. Each method of the Refinement window ` +
        'but damped least squares, stepped until it converged or its budget was used, then restoreBest, on designs of the ' +
        'corpus with their own rows and lists of rows made here. Differential evolution and simulated annealing seeded.',
    seed: SEED,
    methods: METHODS,
    lists: LISTS,
    designs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${nRuns} runs`);
