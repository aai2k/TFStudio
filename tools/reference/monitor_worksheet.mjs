// Records what the JavaScript TFStudio's Monitor Worksheet computes (buildMonitorWorksheet and
// autoChipLambdas of utils/monitoring/monoSim/worksheet.js), into crates/tf-monitor/tests/data/
// monitor_worksheet.json, so the Rust tests of tf-monitor run without the JavaScript app.
//
//   node tools/reference/monitor_worksheet.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each design is
// run with each list of options; a number that is not finite is written as null, and an infinite
// thickness error as the string "Infinity".

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-monitor', 'tests', 'data', 'monitor_worksheet.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { buildMonitorWorksheet, autoChipLambdas } = await load('src/utils/monitoring/monoSim.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

// Layers as a design stores them: air first, so the last of the list is deposited first.
const layers = list => list.map(([material, thickness], i) => ({ id: `f${i}`, material, thickness, locked: false }));
const part = (name, front, extra = {}) => ({
    tfs_version: '1.0', id: `monitor-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode: 'front_only', mfEvalMode: 'side',
    frontLayers: layers(front), backLayers: [], referenceWavelength: 550, notes: '', ...extra,
});
const qw = n => 550 / (4 * n);
const mirror = Array.from({ length: 6 }, () => [['TiO2', qw(2.4)], ['SiO2', qw(1.46)]]).flat().reverse();
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const filter = [...Array.from({ length: 4 }, () => [['TiO2', qw(2.4)], ['MgF2', qw(1.38)]]).flat(),
    ['SiO2', 2 * qw(1.46)], ...Array.from({ length: 4 }, () => [['MgF2', qw(1.38)], ['TiO2', qw(2.4)]]).flat()];
const absorbing = [['SiO2', 80], ['Ge', 12], ['SiO2', 140], ['Si', 20], ['TiO2', 60]];
const odd = [['SiO2', 120.5], ['TiO2', 47.3], ['MgF2', 150.2], ['TiO2', 8.4], ['SiO2', 0], ['Ta2O5', 70]];

const DESIGNS = [
    ['ar4', part('ar4', ar4)],
    ['mirror', part('mirror', mirror)],
    ['filter', part('filter', filter)],
    ['absorbing layers', part('absorbing', absorbing)],
    ['odd thicknesses and a zero layer', part('odd', odd)],
    ['reference 633', part('ref633', ar4, { referenceWavelength: 633 })],
];

const base = { withCurve: false };
const OPTIONS = [
    ['defaults', {}],
    ['two to a chip, R at 30 deg p', { layersPerChip: 2, char: 'R', theta: 30, pol: 'p' }],
    ['one to a chip, A', { layersPerChip: 1, char: 'A' }],
    ['five to a chip, s at 45', { layersPerChip: 5, theta: 45, pol: 's' }],
    ['witness 0.8, errors', { witnessRatio: 0.8, signalErrorPct: 1, absSignalErrorPct: 0.5, maxTerminationErrPct: 2 }],
    ['chip glass SiO2', { chipMaterial: 'SiO2' }],
    ['chips out of order', { chipByStep: [1, 2, 1, 2, 3, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3] }],
    ['wavelengths by step', { lambdaByStep: [500, 500, 500, 600, 600, 600, 700, 700, 700, 450, 450, 450, 550, 550, 550, 620, 620, 620] }],
    ['coarse', { coarse: true }],
];
// Two runs keep their curves, which are long.
const WITH_CURVES = new Set(['ar4/defaults', 'odd thicknesses and a zero layer/one to a chip, A']);

const clean = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : (value === Infinity ? 'Infinity' : null);
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)]));
    return value;
};
const normalized = value => JSON.parse(JSON.stringify(clean(value)));

const cases = [];
for (const [designName, design] of DESIGNS) {
    const resolveMat = designMaterialLookup(design);
    for (const [optionName, options] of OPTIONS) {
        const withCurve = WITH_CURVES.has(`${designName}/${optionName}`);
        const asked = { ...base, withCurve, ...options };
        let sheet, error = null;
        try { sheet = normalized(buildMonitorWorksheet(design, resolveMat, asked)); } catch (e) { error = { code: e.code ?? null, materialId: e.materialId ?? null, message: e.message }; }
        let lambdas = null, searchError = null;
        try { lambdas = autoChipLambdas(design, resolveMat, asked); } catch (e) { searchError = e.code ?? e.message; }
        cases.push({ name: `${designName}/${optionName}`, design, options: asked, sheet: sheet ?? null, error, lambdas, searchError });
    }
    const own = cases.filter(c => c.name.startsWith(`${designName}/`));
    console.log(`  ${designName}: ${own.filter(c => c.sheet).length} worksheets, ${own.filter(c => c.error).length} errors`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/monitor_worksheet.mjs from TFStudio ${jsVersion}. buildMonitorWorksheet and ` +
        `autoChipLambdas of utils/monitoring/monoSim/worksheet.js on designs built there. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
