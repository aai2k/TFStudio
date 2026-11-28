// Records what the JavaScript TFStudio's Refinement run (runRefinement) does, into
// crates/tf-refine/tests/data/run.json: for designs of its fixture corpus and some built here,
// each way the window starts a run: one method, a list of methods tried from the same start,
// and the multi-start of damped least squares. For each run the result it resolves to (how it
// ended, the merits, the iteration count, the layers) and the rows it records for the Design
// History. The Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/run.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each optimizer
// job runs on the calling thread (InThreadOptimizerWorker), as the app's own headless tests do
// (tests/refinement_headless.mjs). A design lit by a cone of angles is left out and environments
// are dropped. A design is recorded by its surface modes and layers as [material, thickness, locked];
// a design of the corpus is read from its file by name. A number that is not finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-refine', 'tests', 'data', 'run.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_kernel.mjs');
const { installation } = await load('tests/_designCorpusApp.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { makeOperand, makeConeSpec, coneIsActive } = await load('src/utils/physics/optimizer.js');
const { runRefinement } = await load('src/utils/refinement/runRefinement.js');
const { InThreadOptimizerWorker } = await load('src/utils/workers/inThreadOptimizerWorker.js');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const row = (id, type, fields = {}) => makeOperand({ id, type, enabled: true, ...fields });
const makeWorker = () => new InThreadOptimizerWorker();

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
};

const CONSTRUCTED = {
    ar4: () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        surfaceMode: 'front_only', mfEvalMode: 'side', backLayers: [],
        frontLayers: [['TiO2', 25], ['SiO2', 40], ['TiO2', 110], ['SiO2', 85]]
            .map(([material, thickness], i) => ({ id: `L${i + 1}`, material, thickness, locked: false })),
    }),
    // One layer held where it is.
    ar4locked: () => {
        const d = CONSTRUCTED.ar4();
        d.frontLayers[2].locked = true;
        return d;
    },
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
    'back-only': () => ({
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: 'BK7', thickness: 1.0 },
        surfaceMode: 'back_only', mfEvalMode: 'side',
        frontLayers: [],
        backLayers: [['TiO2', 30], ['SiO2', 90]].map(([material, thickness], i) => ({ id: `B${i}`, material, thickness, locked: false })),
    }),
};

// The tests that replay these run in a debug build, so the corpus is one design with one list.
const CORPUS_DESIGNS = ['builtin-bare-ids-qw-mirror'];

// The ways a run is started: [label, settings, list]. A list is a list of rows named in LISTS.
const SETTINGS = [
    ['dls 60', { method: 'dls', maxIter: 60 }],
    ['sqp 40', { method: 'sqp', maxIter: 40 }],
    ['cg 60', { method: 'cg', maxIter: 60 }],
    ['newton 40', { method: 'newton', maxIter: 40 }],
    ['newton-cg 40', { method: 'newton-cg', maxIter: 40 }],
    ['trust-region 40', { method: 'trust-region', maxIter: 40 }],
    ['sa 60', { method: 'sa', maxIter: 60, seed: 3 }],
    ['de 15', { method: 'de', maxIter: 15, seed: 3 }],
    ['dls-multi', { method: 'dls-multi', maxIter: 30, nRestarts: 3, perturbPct: 30, seed: 5, threads: 2 }],
    ['dls-multi one restart', { method: 'dls-multi', maxIter: 30, nRestarts: 1, seed: 5 }],
    ['list dls cg', { method: ['dls', 'cg'] }],
    ['list cg sqp trust-region', { method: ['cg', 'sqp', 'trust-region'] }],
    ['list dls sa multi', { method: ['dls', 'sa', 'dls-multi'], nRestarts: 2, perturbPct: 20, seed: 9, threads: 2 }],
];

const layers = list => (list ?? []).map(l => [l.material, num(l.thickness), !!l.locked]);

function recordOf(result, rows) {
    return {
        completed: result.completed,
        stopReason: result.stopReason ?? null,
        message: result.message ?? null,
        mf: num(result.mf), omf: num(result.omf),
        mfInitial: num(result.mfInitial), omfInitial: num(result.omfInitial),
        iter: result.iter ?? null,
        frontLayers: result.frontLayers ? layers(result.frontLayers) : null,
        backLayers: result.backLayers ? layers(result.backLayers) : null,
        seed: result.seed ?? null,
        rows: rows.map(r => ({
            method: r.method, restarts: r.restarts ?? null, iter: r.iter, mf: num(r.mf), omf: num(r.omf),
            seed: r.seed ?? null, layerSide: r.layerSide,
            frontLayers: layers(r.frontLayers), backLayers: layers(r.backLayers),
        })),
    };
}

async function runOnce(design, ops, settings) {
    const rows = [];
    const log = console.log, error = console.error;
    console.log = () => {}; console.error = () => {};
    try {
        const result = await runRefinement(structuredClone(design), ops.map(op => ({ ...op })), settings, {
            makeWorker, onRecord: r => rows.push(r),
        });
        return recordOf(result, rows);
    } catch (e) {
        return { error: String(e.message ?? e) };
    } finally {
        console.log = log; console.error = error;
    }
}

const designs = [];
let nRuns = 0;
const take = async (name, design, lists, corpus) => {
    const runs = [];
    for (const [listName, ops] of lists) {
        for (const [label, settings] of SETTINGS) {
            const run = { list: listName, label, settings, ...(await runOnce(design, ops, settings)) };
            runs.push(run);
            nRuns++;
        }
    }
    designs.push({
        name, corpus,
        surfaceMode: design.surfaceMode ?? 'front_only', mfEvalMode: design.mfEvalMode ?? 'side',
        frontLayers: layers(design.frontLayers), backLayers: layers(design.backLayers), runs,
    });
    console.log(`  ${name}: ${runs.length} runs`);
};

for (const [name, make] of Object.entries(CONSTRUCTED)) {
    await take(name, make(), [['ar', LISTS.ar]], false);
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
for (const name of Object.keys(manifest.fixtures)) {
    if (!CORPUS_DESIGNS.includes(name)) continue;
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-run-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const design = withHerpinRecords(started.store[Object.keys(started.store)[0]]);
        if (unresolvedMaterials(design).length) { console.log(`  ${name}: unresolved materials`); continue; }
        if (coneIsActive(makeConeSpec(design.cone || {}))) { console.log(`  ${name}: lit by a cone, left out`); continue; }
        delete design.environments;
        await take(name, design, [['ar', LISTS.ar]], true);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

// Runs that end before they start, and a run stopped at once.
const starts = CONSTRUCTED.ar4();
const refused = [];
const none = LISTS.ar.map(op => ({ ...op, enabled: false }));
refused.push({ label: 'no enabled row', ...(await runOnce(starts, none, { method: 'dls', maxIter: 5 })) });
const unknown = [row('bad', 'ZZZ', { lambdaStart: 500, weight: 1 })];
refused.push({ label: 'a row of a type nobody knows', ...(await runOnce(starts, unknown, { method: 'dls', maxIter: 5 })) });
const text = JSON.stringify({
    source: `Written by tools/reference/run.mjs from TFStudio ${jsVersion}. runRefinement on designs of the corpus and ` +
        'designs built there, each way the Refinement window starts a run.',
    lists: LISTS,
    designs,
    refused,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${nRuns} runs`);
