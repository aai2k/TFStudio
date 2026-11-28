// Records what the JavaScript TFStudio's Process Exporter computes (buildDepositionModel,
// computeStepSpectra and computeSpectrum of components/windows/dataExchange/processSimulator/
// model.js), into crates/tf-monitor/tests/data/process_spectra.json, so the Rust tests of
// tf-monitor run without the JavaScript app.
//
//   node tools/reference/process_spectra.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-monitor', 'tests', 'data', 'process_spectra.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { buildDepositionModel, computeSpectrum, computeStepSpectra } =
    await load('src/components/windows/dataExchange/processSimulator/model.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, front, back, extra = {}) => ({
    tfs_version: '1.0', id: `process-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1.5 }, surfaceMode: 'both_independent', mfEvalMode: 'total',
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '', ...extra,
});
const qw = n => 550 / (4 * n);
const mirror = Array.from({ length: 6 }, () => [['TiO2', qw(2.4)], ['SiO2', qw(1.46)]]).flat();
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const withZero = [['SiO2', 90], ['TiO2', 0], ['MgF2', 120], ['TiO2', 45]];

const DESIGNS = [
    ['ar4 and mirror', part('ar4', ar4, mirror)],
    ['mirror and ar4', part('mirror', mirror, ar4)],
    ['a zero layer', part('zero', withZero, withZero.slice().reverse())],
    ['absorbing substrate', part('absorbing', ar4, [], { substrate: { material: 'BK7', thickness: 8 } })],
];

const base = { quantity: 'T', aoi: 0, polarization: 'avg', lambdaStart: 400, lambdaEnd: 1100, lambdaStep: 20 };
const setups = [
    ['front, back bare', { ...base, activeSide: 'front', secondSurface: 'bare' }],
    ['front, back coated, R at 30 deg s', { ...base, activeSide: 'front', secondSurface: 'coated', quantity: 'R', aoi: 30, polarization: 's' }],
    ['back, front coated, T at 45 deg p', { ...base, activeSide: 'back', secondSurface: 'coated', aoi: 45, polarization: 'p' }],
    ['back, front bare', { ...base, activeSide: 'back', secondSurface: 'bare', quantity: 'R' }],
    ['front on chips of three', { ...base, activeSide: 'front', secondSurface: 'bare', chips: { chipByStep: null, chipMaterial: null, witnessRatio: 1, perChip: 3 } }],
    ['front on chips, glass SiO2, ratio 0.9, out of order', { ...base, activeSide: 'front', secondSurface: 'bare', chips: { chipByStep: [1, 2, 1, 2, 3, 3, 1, 2, 3, 1, 2, 3], chipMaterial: 'SiO2', witnessRatio: 0.9 } }],
    ['back on chips of two', { ...base, activeSide: 'back', secondSurface: 'coated', chips: { chipByStep: null, chipMaterial: null, witnessRatio: 1, perChip: 2 } }],
];

const planFor = (chips, count) => {
    if (!chips) return null;
    const chipByStep = chips.chipByStep && chips.chipByStep.length === count ? chips.chipByStep
        : Array.from({ length: count }, (_, step) => Math.floor(step / (chips.perChip || 3)) + 1);
    return { chipByStep, chipMaterial: chips.chipMaterial, witnessRatio: chips.witnessRatio };
};
const clean = value => JSON.parse(JSON.stringify(value, (key, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));

const cases = [];
for (const [designName, design] of DESIGNS) {
    for (const [setupName, setup] of setups) {
        const stepCount = (setup.activeSide === 'front' ? design.frontLayers : design.backLayers).length;
        const chips = planFor(setup.chips, stepCount);
        const deposition = buildDepositionModel(design, setup.activeSide, chips);
        const options = {
            activeDep: deposition.activeDep, otherDep: deposition.otherDep, chips: deposition.chips,
            activeSide: setup.activeSide, secondSurface: setup.secondSurface, quantity: setup.quantity,
            aoi: setup.aoi, polarization: setup.polarization, lambdaStart: setup.lambdaStart,
            lambdaEnd: setup.lambdaEnd, lambdaStep: setup.lambdaStep,
            incidentMat: deposition.incidentMat, substrateMat: deposition.substrateMat,
            exitMat: deposition.exitMat, substrateThk: deposition.substrateThk,
        };
        const n = deposition.activeDep.length;
        const baseline = computeSpectrum({ ...options, layerIdx: 0, frac: 0 });
        const steps = computeStepSpectra(options);
        const lives = (n === 0 ? [] : [[1, 0.5], [Math.max(1, Math.ceil(n / 2)), 0.25], [n, 1], [n, 0.999]]).map(([layerIdx, frac]) => ({
            layerIdx, frac, values: computeSpectrum({ ...options, layerIdx, frac }).values,
        }));
        cases.push({
            name: `${designName}/${setupName}`, design,
            setup: { ...setup, chips: chips ? { ...chips } : null },
            lambda: baseline.lambda, baseline: clean(baseline.values), steps: steps.map(s => clean(s.values)), lives: clean(lives),
        });
    }
    console.log(`  ${designName}: ${cases.filter(c => c.name.startsWith(`${designName}/`)).length} runs`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/process_spectra.mjs from TFStudio ${jsVersion}. computeStepSpectra and computeSpectrum of ` +
        `components/windows/dataExchange/processSimulator/model.js on designs built there. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
