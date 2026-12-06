// Records what the JavaScript TFStudio's Specification checks give (evaluateQualifier of
// utils/synthesis/qualifiers/evaluate.js), into crates/tf-merit/tests/data/qualifiers.json, so the
// Rust tests of tf-merit's `qualifier_results` run without the JavaScript app.
//
//   node tools/reference/qualifiers.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Every design is
// read by every check, at the default step (coarse) and at each check's own Step. Band checks
// use 0.1 nm by default, and explicit left edges read the left crossing directly.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'qualifiers.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { evaluateQualifiers } = await load('src/utils/synthesis/qualifiers/evaluate.js');
const { finishCompare } = await load('src/utils/synthesis/qualifiers/format.js');
const { bandCrossings } = await load('src/utils/synthesis/qualifiers/bandScan.js');
const { buildEvalContext } = await load('src/utils/physics/optimizer.js');
const { MONITOR_FLAG } = await load('src/utils/physics/statusMonitorEvaluation.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, surfaceMode, front, back, extra = {}) => ({
    tfs_version: '1.0', id: `qualifiers-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode: 'side',
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '', ...extra,
});

const qw = n => 550 / (4 * n);
const mirror = Array.from({ length: 4 }, () => [['TiO2', qw(2.4)], ['MgF2', qw(1.38)]]).flat();
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const filter = [...mirror, ['SiO2', 2 * qw(1.46)], ...[...mirror].reverse()];

const DESIGNS = {
    mirror: part('mirror', 'front_only', mirror, []),
    ar4: part('ar4', 'front_only', ar4, []),
    'both sides': part('both sides', 'both_independent', ar4, ar4.slice().reverse()),
    'back only': part('back only', 'back_only', [], ar4),
    'front, scored whole': part('front whole', 'front_only', ar4, [], { mfEvalMode: 'total' }),
    symmetric: part('symmetric', 'symmetric', mirror, mirror.slice().reverse()),
    filter: part('filter', 'front_only', filter, []),
};

const base = { enabled: true, aoi: 0, pol: 'avg', cmp: 'ge', target: 0.5, tol: 0.01 };
const QUALIFIERS = [
    { ...base, kind: 'T_AT', lambda: 550 }, { ...base, kind: 'R_AT', lambda: 550, cmp: 'le', target: 0.02 },
    { ...base, kind: 'A_AT', lambda: 500, aoi: 30, pol: 's', cmp: 'le', target: 0.1 },
    { ...base, kind: 'T_AT', lambda: 0 },
    { ...base, kind: 'T_AVG', lambdaStart: 400, lambdaEnd: 700 },
    { ...base, kind: 'R_AVG', lambdaStart: 450, lambdaEnd: 650, cmp: 'between', lo: 0.1, hi: 0.9 },
    { ...base, kind: 'R_AVG', lambdaStart: 450, lambdaEnd: 650, flag: 3 },
    { ...base, kind: 'A_AVG', lambdaStart: 400, lambdaEnd: 800, cmp: 'le', target: 0.05, aoi: 45, pol: 'p' },
    { ...base, kind: 'MIN_MAX', channel: 'T', direction: 'min', lambdaStart: 500, lambdaEnd: 600 },
    { ...base, kind: 'MIN_MAX', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, cmp: 'le', target: 0.99, flag: 2 },
    { ...base, kind: 'MIN_MAX', channel: 'R', direction: 'min', lambdaStart: 400, lambdaEnd: 800, flag: 2 },
    { ...base, kind: 'INTEGRAL', channel: 'T', lambdaStart: 380, lambdaEnd: 780 },
    { ...base, kind: 'INTEGRAL', channel: 'R', lambdaStart: 380, lambdaEnd: 780, source: { id: 'D65' }, detector: { id: 'photopic' }, flag: 2 },
    { ...base, kind: 'CENTRAL_LAMBDA', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, cmp: 'eq', target: 550, tol: 5 },
    { ...base, kind: 'CENTRAL_LAMBDA', channel: 'T', direction: 'min', lambdaStart: 400, lambdaEnd: 800, flag: 3 },
    { ...base, kind: 'FWHM', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, level: 0.5, cmp: 'le', target: 300 },
    { ...base, kind: 'FWHM', channel: 'T', direction: 'max', lambdaStart: 540, lambdaEnd: 560, level: 0.5 },
    { ...base, kind: 'FWHM', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, level: 0.3, flag: 3 },
    { ...base, kind: 'EDGE_LAMBDA', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, edgeSide: 'left', cmp: 'eq', target: 480 },
    { ...base, kind: 'EDGE_LAMBDA', channel: 'R', direction: 'max', lambdaStart: 400, lambdaEnd: 800, edgeSide: 'right' },
    { ...base, kind: 'EDGE_LAMBDA', channel: 'T', direction: 'min', lambdaStart: 450, lambdaEnd: 700 },
    { ...base, kind: 'THICKNESS_BUDGET', cmp: 'le', target: 2000, tol: 10 },
    { ...base, kind: 'THICKNESS_BUDGET', side: 'front', cmp: 'le', target: 100 },
    { ...base, kind: 'THICKNESS_BUDGET', side: 'back', cmp: 'le', target: 100 },
    { ...base, kind: 'LAYER_COUNT', cmp: 'eq', target: 4, tol: 0 },
    { ...base, kind: 'LAYER_COUNT', side: 'back', cmp: 'ge', target: 1 },
    { ...base, kind: 'PPEF', curveId: 'nothing', cmp: 'le', target: 1 },
    { ...base, kind: 'NOPE' },
    { ...base, enabled: false, kind: 'T_AT', lambda: 550 },
];

const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);
const normalized = result => JSON.parse(JSON.stringify(result, (key, value) => clean(value)));

function referenceCheck(q, design, resolveMaterial, coarse) {
    if (q.kind !== 'FWHM' && q.kind !== 'EDGE_LAMBDA') {
        return evaluateQualifiers([q], design, resolveMaterial, { coarse })[0];
    }
    // The width and edge checks use the status monitor's step by default.
    const check = { ...q, flag: coarse ? MONITOR_FLAG : q.flag ?? MONITOR_FLAG };
    if (q.kind === 'EDGE_LAMBDA' && q.edgeSide === 'left') {
        const crossings = bandCrossings(check, buildEvalContext(design, resolveMaterial));
        const edge = crossings.left();
        return edge == null ? {
            value: null, pass: false, deviation: null, unit: 'nm',
            summaryKey: 'edgeNotCrossed', summaryArgs: [(crossings.level * 100).toFixed(0)],
        } : finishCompare(check, edge, 'nm');
    }
    return evaluateQualifiers([check], design, resolveMaterial)[0];
}

const records = [];
for (const [name, design] of Object.entries(DESIGNS)) {
    const resolve = designMaterialLookup(design);
    const results = coarse => QUALIFIERS.map(q => {
        try { return normalized(referenceCheck(q, design, resolve, coarse)); } catch (e) { return { error: String(e.message) }; }
    });
    records.push({ name, design, coarse: results(true), own: results(false) });
    const own = records[records.length - 1].own;
    console.log(`  ${name}: ${own.filter(r => r.pass === true).length} pass, ${own.filter(r => r.pass === false).length} fail, ${own.filter(r => r.error).length} errors`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/qualifiers.mjs from TFStudio ${jsVersion}. evaluateQualifier with the ` +
        `0.1 nm band scan default and bandCrossings.left for explicit left edges. WASM kernel ${tmmWasmActive()}.`,
    qualifiers: QUALIFIERS, designs: records,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
