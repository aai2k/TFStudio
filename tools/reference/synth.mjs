// Records what the JavaScript TFStudio's needle optimization and gradual evolution do, into
// crates/tf-synth/tests/data/synth.json: the needle scan of a design, a needle run and a gradual
// evolution run, each generation of them. The Rust tests read that file, so they run without the
// JavaScript app.
//
//   node tools/reference/synth.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. The runs use the
// in-process pool of the app's own tests (tests/needle_worker_pool.mjs): the real job handlers of
// the synthesis worker, one job after another, so a run is deterministic. A number that is not
// finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-synth', 'tests', 'data', 'synth.json');
const BATCH = 3;
const POOL_NAMES = ['TiO2', 'SiO2', 'MgF2'];

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { shimBrowserGlobals } = await load('tests/_uiShim.mjs');
shimBrowserGlobals();
const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { makeOperand } = await load('src/utils/physics/optimizer.js');
const { getMaterial } = await load('src/utils/materials/materialDatabase.js');
const { runNeedle } = await load('src/utils/needle/runNeedle.js');
const { runGradualEvolution } = await load('src/utils/gradualEvolution/runGradualEvolution.js');
const { scanNeedlesPFunction, intraMinima } = await load('src/utils/physics/optimizer.js');
const { dispatchSynthesisJob } = await load('src/utils/workers/synthesisWorker.js');
const { makeResolveMat } = await load('src/utils/workers/resolveMat.js');
const { prepare: prepareNeedle } = await load('src/utils/needle/setup.js');
const { prepare: prepareGe } = await load('src/utils/gradualEvolution/setup.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const row = (id, type, fields = {}) => makeOperand({ id, type, enabled: true, ...fields });
// The pool names its materials as the design does: a needle of the material of a layer it goes
// into is left out only where the two ids are the same.
const poolFor = design => {
    const style = (design.frontLayers?.[0] ?? design.backLayers?.[0])?.material?.startsWith('builtin:') ? 'builtin:' : '';
    return POOL_NAMES.map(name => ({ id: style + name, name, mat: getMaterial(name) }));
};

const LISTS = {
    bbar: [row('tgt', 'TGT', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 1, weight: 1 })],
    ar: [
        row('rav0', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('rav30', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 30, pol: 'avg', target: 0, weight: 1 }),
    ],
    // A worst case of a band, a weighted integral and a thickness row that the scan leaves out.
    worst: [
        row('rav', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('tmn', 'TMN', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.98, weight: 1 }),
        row('tiw', 'TIW', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0.98, weight: 1, source: { id: 'D65' }, detector: { id: 'photopic' } }),
        row('tt', 'TT', { target: 400, cmp: 'le', weight: 1e-3 }),
    ],
    // A group delay row has no exact needle slope: the scan differences it.
    phase: [
        row('rav', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('gd', 'GD', { lambdaStart: 560, aoi: 0, pol: 'avg', target: 10, weight: 0.5 }),
    ],
};

const NEEDLE = { maxLayers: 5, deltaNm: 0.5, dMin: 1, refineIter: 12, targetMF: 1e-4, threads: BATCH };
const GE = { maxLayers: 5, maxGeCycles: 2, targetMF: 1e-6, refineIter: 10, dMin: 10, threads: BATCH };
const SCAN = { deltaNm: 0.5, dMin: 1, nIntra: 16 };

const CONSTRUCTED = {
    'seed-sio2': () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        frontLayers: [{ id: 'S', material: 'SiO2', thickness: 100, locked: false }],
        backLayers: [], surfaceMode: 'front_only', mfEvalMode: 'side',
    }),
    // The coating on both sides, each side grown on its own, and a symmetric one.
    'two-sides': () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        surfaceMode: 'both_independent', mfEvalMode: 'side',
        frontLayers: [['TiO2', 40], ['SiO2', 70]].map(([material, thickness], i) => ({ id: `F${i}`, material, thickness, locked: false })),
        backLayers: [['SiO2', 60], ['TiO2', 35]].map(([material, thickness], i) => ({ id: `B${i}`, material, thickness, locked: false })),
    }),
    'mirror-pair': () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        surfaceMode: 'symmetric', mfEvalMode: 'side',
        frontLayers: [['TiO2', 40], ['SiO2', 70]].map(([material, thickness], i) => ({ id: `F${i}`, material, thickness, locked: false })),
        backLayers: [['SiO2', 70], ['TiO2', 40]].map(([material, thickness], i) => ({ id: `B${i}`, material, thickness, locked: false })),
    }),
    'seed-tio2-sio2': () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        surfaceMode: 'front_only', mfEvalMode: 'side', backLayers: [],
        frontLayers: [['TiO2', 30], ['SiO2', 50]].map(([material, thickness], i) => ({ id: `L${i}`, material, thickness, locked: false })),
    }),
};

// A design in a surface mode: one with no back coating is given its front coating reversed, a
// little thicker (as refine.mjs does).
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

const layersOf = layers => (layers ?? []).map(l => [l.material, num(l.thickness), !!l.locked]);

// The in-process pool of the app's tests: the real handlers, one job after another.
function makePool() {
    const runJob = (job, onTick) => new Promise((resolve, reject) => {
        dispatchSynthesisJob(job, makeResolveMat(job.materials || {}, 'headless'), m => {
            if (m.type === 'tick') { onTick?.(m); return; }
            if (m.type === 'error') reject(new Error(m.message)); else resolve(m);
        });
    });
    return {
        map: (jobs, onProgress) => Promise.all(jobs.map((job, i) => runJob(job, onProgress && (m => onProgress(i, m))))),
        run: (job, onProgress) => runJob(job, onProgress),
        terminate() {},
    };
}

const quiet = async fn => {
    const log = console.log, error = console.error;
    console.log = () => {}; console.error = () => {};
    try { return await fn(); } finally { console.log = log; console.error = error; }
};

function scanOf(design, rows, pool) {
    const side = design.surfaceMode === 'back_only' ? 'back' : 'front';
    const sides = design.surfaceMode === 'both_independent' ? ['front', 'back'] : [side];
    const resolveMat = designMaterialLookup(design);
    const out = [];
    for (const sd of sides) {
        const { candidates, mf0 } = scanNeedlesPFunction({
            operands: rows, design, resolveMat, candidateMats: pool, side: sd, ...SCAN,
        });
        out.push({
            side: sd, mf0: num(mf0),
            candidates: intraMinima(candidates).map(c => ({
                pos: num(c.pos), materialId: c.materialId, dMF: num(c.dMF), grad: num(c.grad),
                intra: !!c.intra, layerK: c.layerK ?? null, frac: c.frac ?? null,
            })),
        });
    }
    return out;
}

// The best few improving candidates of the scan, each put in and refined as the worker does it:
// the way a needle run takes it (the candidate of the needle pipeline) and the way gradual
// evolution does (two passes).
async function candidatesOf(design, rows, pool) {
    const side = design.surfaceMode === 'back_only' ? 'back' : 'front';
    const resolveMat = designMaterialLookup(design);
    const { candidates } = scanNeedlesPFunction({ operands: rows, design, resolveMat, candidateMats: pool, side, ...SCAN });
    const improving = intraMinima(candidates).filter(c => c.dMF < 0)
        .sort((a, b) => (a.dMF - b.dMF) || ((a.pos ?? 0) - (b.pos ?? 0)) || (a.materialId < b.materialId ? -1 : 1))
        .slice(0, 3);
    const needle = prepareNeedle(design, rows, pool);
    const ge = prepareGe(design, rows, pool);
    const refined = async (prep, pipeline, cand, dlsIter, engine) => {
        const job = {
            type: 'candidate', pipeline, operands: prep.operands, design, materials: prep.materials,
            cand: { ...cand, _cid: 0 }, dMin: pipeline === 'ge' ? GE.dMin : NEEDLE.dMin, dlsIter, jobId: 'c', engine, side: cand.side,
        };
        const result = await quiet(() => makePool().run(job));
        return {
            dOpt: num(result.dOpt), mf: num(result.mfAfter ?? result.mfNow), omf: num(result.omf),
            kept: !!result.needleKept, front: layersOf(result.frontLayers), back: layersOf(result.backLayers),
        };
    };
    const out = [];
    for (const c of improving) {
        out.push({
            pos: num(c.pos), materialId: c.materialId, intra: !!c.intra, layerK: c.layerK ?? null, frac: c.frac ?? null, side: c.side,
            needle: await refined(needle, 'needle', c, NEEDLE.refineIter, 'trust-region'),
            ge: await refined(ge, 'ge', c, Math.min(GE.refineIter, 15), 'cg'),
        });
    }
    return out;
}

async function needleRun(design, rows, pool) {
    const generations = [];
    let result;
    try {
        result = await quiet(() => runNeedle(design, rows, { ...NEEDLE, pool }, {
            makeWorkerPool: makePool,
            onGeneration: g => generations.push({
                genNum: g.genNum, mf: num(g.mf), omf: num(g.omf), dMF: num(g.dMF), side: g.side,
                layerCount: g.layerCount, insertMat: g.insertMat ?? null, rescued: !!g.rescued, final: !!g.final,
                tot: num(g.tot), front: layersOf(g.frontSnap), back: layersOf(g.backSnap),
            }),
        }));
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    return {
        stopReason: result.stopReason, completed: result.completed,
        mf: num(result.mf), omf: num(result.omf),
        front: result.frontLayers ? layersOf(result.frontLayers) : null,
        back: result.backLayers ? layersOf(result.backLayers) : null,
        generations,
    };
}

async function geRun(design, rows, pool) {
    const history = [];
    let result;
    try {
        result = await quiet(() => runGradualEvolution(design, rows, { ...GE, pool }, {
            makeWorkerPool: makePool,
            onRow: (r, info) => {
                const entry = {
                    id: r.id, genNum: r.genNum, type: r.type, mf: num(r.mf), omf: num(r.omf), dMF: num(r.dMF),
                    layerCount: r.layerCount, insertMat: r.insertMat ?? null, side: r.side, tot: num(r.tot),
                    front: layersOf(r.frontSnap), back: layersOf(r.backSnap),
                };
                if (info.replacesLast) history[history.length - 1] = entry; else history.push(entry);
            },
        }));
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    return {
        stopReason: result.stopReason, completed: result.completed, mf: num(result.mf), geSteps: result.geSteps ?? null,
        front: result.frontLayers ? layersOf(result.frontLayers) : null,
        back: result.backLayers ? layersOf(result.backLayers) : null,
        history,
    };
}

// The designs: two built here and a few of the corpus, one in other surface modes too.
const cases = [];
for (const name of Object.keys(CONSTRUCTED)) {
    const design = CONSTRUCTED[name]();
    cases.push({ name, surfaceMode: design.surfaceMode, mfEvalMode: design.mfEvalMode, design });
}
const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const CORPUS = {
    'back-only-side': [null],
    'front-only-total-mode': [null],
};
for (const name of Object.keys(CORPUS)) {
    if (!manifest.fixtures[name]) continue;
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-synth-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const design = withHerpinRecords(started.store[Object.keys(started.store)[0]]);
        if (unresolvedMaterials(design).length) continue;
        delete design.environments;
        delete design.meritOperands;
        for (const variant of CORPUS[name]) {
            const d = variant ? variantOf(design, variant[0], variant[1]) : design;
            cases.push({
                name, surfaceMode: d.surfaceMode ?? 'front_only', mfEvalMode: d.mfEvalMode ?? 'side', design: d,
                corpus: true,
            });
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const runs = [];
for (const c of cases) {
    for (const [list, rows] of Object.entries(LISTS)) {
        const t0 = Date.now();
        const pool = poolFor(c.design);
        const run = {
            design: c.name, corpus: !!c.corpus, surfaceMode: c.surfaceMode, mfEvalMode: c.mfEvalMode, list,
            backLayers: layersOf(c.design.backLayers),
            frontLayers: layersOf(c.design.frontLayers),
            pool: pool.map(p => p.id),
            scan: scanOf(c.design, rows, pool),
            candidates: await candidatesOf(c.design, rows, pool),
            needle: await needleRun(c.design, rows, pool),
            ge: await geRun(c.design, rows, pool),
        };
        runs.push(run);
        console.log(`  ${c.name} ${c.surfaceMode}+${c.mfEvalMode} ${list}: needle ${run.needle.stopReason ?? run.needle.error} ` +
            `${run.needle.generations?.length ?? 0} gens, ge ${run.ge.stopReason ?? run.ge.error} ${run.ge.history?.length ?? 0} rows, ` +
            `${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
}

const settings = o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'pool'));
const text = JSON.stringify({
    source: `Written by tools/reference/synth.mjs from TFStudio ${jsVersion}. scanNeedlesPFunction with intraMinima, runNeedle ` +
        'and runGradualEvolution on an in-process pool of the synthesis worker\'s own handlers, on designs of the corpus and two built here.',
    needle: settings(NEEDLE), ge: settings(GE), scan: SCAN,
    lists: LISTS, runs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${runs.length} runs`);
