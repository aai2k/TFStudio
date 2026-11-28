// Records the Newton system of the JavaScript TFStudio, `_newtonSystem` of its engine, on the
// designs of its fixture corpus, into crates/tf-merit/tests/data/newton.json: the gradient J^T r
// of half the sum of squares, its Hessian (J^T J plus the curvature where the engine assembles
// it) and which of the two it took. The Rust tests read that file, so they run without the
// JavaScript app.
//
//   node tools/reference/newton.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Designs are
// loaded the way refine.mjs loads them; one lit by a cone of angles is left out and environments
// are dropped. A number that is not finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'newton.json');
const MAX_FREE = 30;

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { makeOperand, makeConeSpec, coneIsActive } = await load('src/utils/physics/optimizer.js');
const { TrustRegionNewtonOptimizer } = await load('src/utils/optimizers/trustRegionNewton.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);
const row = (id, type, fields = {}) => makeOperand({ id, type, ...fields });

const LISTS = {
    // Rows the exact Hessian covers: a point, a band, a weighted band, a range target, the
    // thickness limits and a worst case.
    curved: [
        row('t550', 'T', { lambdaStart: 550, aoi: 0, pol: 's', target: 0.9, weight: 1 }),
        row('r600', 'R', { lambdaStart: 600, aoi: 30, pol: 'p', target: 0.02, weight: 2 }),
        row('a500', 'A', { lambdaStart: 500, aoi: 15, pol: 'avg', target: 0, weight: 1 }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0.95, weight: 1 }),
        row('rav', 'RAV', { lambdaStart: 450, lambdaEnd: 650, aoi: 40, pol: 'avg', target: 0, weight: 1 }),
        row('tiw', 'TIW', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0.9, source: { id: 'D65' }, detector: { id: 'photopic' }, weight: 1 }),
        row('tgt', 'TGT', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 0.9, weight: 1 }),
        row('rgt', 'RGT', { lambdaStart: 450, lambdaEnd: 650, aoi: 20, pol: 'p', target: 0.08, targetEnd: 0.03, rampPoints: 21, weight: 2 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 10, weight: 1e-3 }),
        row('mxt', 'MXT', { lambdaStart: 1, lambdaEnd: 99, target: 150, weight: 1e-3 }),
        row('tt', 'TT', { target: 600, cmp: 'le', weight: 1e-4 }),
    ],
    // A worst case has no curvature of its own: the Hessian is J^T J plus that of the other row.
    worst: [
        row('rav0', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('tmn', 'TMN', { lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0.9, weight: 1 }),
    ],
    ar: [
        row('rav0', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('rav30', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 30, pol: 'avg', target: 0, weight: 1 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 10, weight: 1e-3 }),
    ],
    // A row with no curvature worked out: the whole system is Gauss-Newton.
    gauss: [
        row('rav0', 'RAV', { lambdaStart: 420, lambdaEnd: 680, aoi: 0, pol: 'avg', target: 0, weight: 1 }),
        row('mxwt', 'MXWT', { lambdaStart: 450, lambdaEnd: 650, aoi: 0, pol: 'avg', target: 540, weight: 1 }),
        row('tdb', 'TDB', { lambdaStart: 550, lambdaEnd: 550, aoi: 0, pol: 'avg', target: -25, weight: 1 }),
    ],
};

const VARIANTS = [
    ['front_only', 'side'], ['front_only', 'total'], ['back_only', 'side'], ['back_only', 'total'],
    ['symmetric', 'side'], ['both_independent', 'side'],
];
const VARIANT_DESIGNS = ['operand-families', 'builtin-bare-ids-qw-mirror', 'absorbing-substrate-both-sides-total'];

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

function system(rows, design) {
    const resolveMat = designMaterialLookup(design);
    let engine;
    try {
        engine = new TrustRegionNewtonOptimizer(rows, design, resolveMat);
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    const start = engine.thicknesses.slice();
    const free = start.map((_, i) => i).filter(i => !engine.lockedMask[i]);
    if (free.length > MAX_FREE) return { error: 'too many layers' };
    let sys;
    try {
        sys = engine._newtonSystem(start, free);
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    return {
        start,
        free,
        model: engine.hessianModel,
        hessian: sys.H.map(r => r.map(num)),
        gradient: sys.Jtr.map(num),
    };
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const designs = [];
let nRuns = 0, nNewton = 0;
for (const name of Object.keys(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-newton-'));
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
                    ...system(rows, d),
                };
                if (list === 'own') run.rows = rows;
                runs.push(run);
                nRuns++;
                if (run.model === 'newton') nNewton++;
            }
        }
        designs.push({ name, runs });
        const done = runs.filter(r => !r.error);
        console.log(`  ${name}: ${runs.length} runs, ${done.length} systems, ${done.filter(r => r.model === 'newton').length} with curvature`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const text = JSON.stringify({
    source: `Written by tools/reference/newton.mjs from TFStudio ${jsVersion}. _newtonSystem at the start of each design of ` +
        `the corpus, with the rows of the design and three lists of rows made here, for designs of at most ${MAX_FREE} free layers.`,
    lists: LISTS,
    designs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${nRuns} runs, ${nNewton} with curvature`);
