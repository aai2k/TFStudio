// Records what the JavaScript TFStudio's damped least-squares refiner (the Refinement window's
// DLS method) does on the designs of its fixture corpus, into
// crates/tf-refine/tests/data/refine.json: the engine's start, the merit after every step, and
// the thicknesses and merit it ends at. The Rust tests read that file, so they run without the
// JavaScript app.
//
//   node tools/reference/refine.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each design is loaded the way merit.mjs loads it; one lit by a cone of angles is left
// out, and environments are dropped.
//
// Each design is refined with four lists of rows made here, and with the rows of the design if
// it holds any: an antireflection merit over two angles, flat and sloping range targets, worst
// cases of a band, and the wavelength of a peak. A few designs are also run in each surface
// mode and way of scoring, as jacobian.mjs does. A run is the loop of the Refinement window:
// step until the engine has converged or a budget of steps is used, then restore the best
// point. A number that is not finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-refine', 'tests', 'data', 'refine.json');
const BUDGET = 80;

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { DLSOptimizer, makeOperand, makeConeSpec, coneIsActive } = await load('src/utils/physics/optimizer.js');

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
    worst: [
        row('tmn', 'TMN', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.95, weight: 1 }),
        row('rmx', 'RMX', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.02, weight: 1 }),
        row('tav', 'TAV', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.97, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 8, weight: 1e-3 }),
    ],
    // Rows read in decibels, with a worst case over a band: where T is blocked.
    decibel: [
        row('tdb', 'TDB', { lambdaStart: 550, lambdaEnd: 550, aoi: 0, pol: 'avg', target: -25, weight: 1 }),
        row('tdbmx', 'TDBMX', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: -20, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 8, weight: 1e-3 }),
    ],
    wave: [
        row('mxwt', 'MXWT', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 540, weight: 1 }),
        row('tav', 'TAV', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.9, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 8, weight: 1e-3 }),
    ],
};

const VARIANTS = [
    ['front_only', 'side'], ['front_only', 'total'], ['back_only', 'side'], ['back_only', 'total'],
    ['symmetric', 'side'], ['both_independent', 'side'],
];
const VARIANT_DESIGNS = ['operand-families', 'builtin-bare-ids-qw-mirror', 'absorbing-substrate-both-sides-total'];

// A design in a surface mode: one with no back coating is given its front coating reversed, a
// little thicker (as jacobian.mjs does).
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

function refine(rows, design) {
    const resolveMat = designMaterialLookup(design);
    let engine;
    try {
        engine = new DLSOptimizer(rows, design, resolveMat);
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    const start = engine.thicknesses.slice();
    const free = start.map((_, i) => i).filter(i => !engine.lockedMask[i]);
    const trajectory = [engine.mf];
    for (let i = 0; i < BUDGET && !engine.isConverged(); i++) {
        engine.step();
        trajectory.push(engine.mf);
    }
    engine.restoreBest();
    return {
        start,
        free,
        trajectory: trajectory.map(num),
        thicknesses: engine.thicknesses.map(num),
        merit: num(engine.mfBest),
        iterations: engine.iter,
        stoppedBy: engine.convergedBy,
        damping: num(engine.lamD),
    };
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const designs = [];
let nRuns = 0;
for (const name of Object.keys(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-refine-'));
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
                const run = {
                    list, surfaceMode, mfEvalMode,
                    backLayers: (d.backLayers ?? []).map(l => ({ material: l.material, thickness: l.thickness, locked: !!l.locked })),
                    ...refine(rows, d),
                };
                if (list === 'own') run.rows = rows;
                runs.push(run);
                nRuns++;
            }
        }
        designs.push({ name, runs });
        const done = runs.filter(r => !r.error);
        console.log(`  ${name}: ${runs.length} runs, ${done.length} refined, ` +
            `merit ${done.slice(0, 2).map(r => `${r.trajectory[0]?.toExponential(2)}->${r.merit?.toExponential(2)} in ${r.iterations}`).join(', ')}`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const text = JSON.stringify({
    source: `Written by tools/reference/refine.mjs from TFStudio ${jsVersion}. DLSOptimizer stepped until it converged ` +
        `or ${BUDGET} steps were used, then restoreBest, on each design of the corpus with the rows of the design ` +
        'and four lists of rows made here.',
    budget: BUDGET,
    lists: LISTS,
    designs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${nRuns} runs`);
