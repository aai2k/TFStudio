// Records what the JavaScript TFStudio's Monte Carlo error analysis computes (runErrorAnalysisMC and
// trialCurve of utils/physics/errorAnalysis/), into crates/tf-montecarlo/tests/data/monte_carlo.json,
// so the Rust tests of tf-montecarlo run without the JavaScript app.
//
//   node tools/reference/monte_carlo.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each case holds the
// request the window sends the backend (written by this repository's own `monteCarloRequest.js`)
// and the result the JavaScript run gives on the same design and settings, with the same seed.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-montecarlo', 'tests', 'data', 'monte_carlo.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const mine = file => import(pathToFileURL(join(REPO, 'app', 'src', file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { runErrorAnalysisMC } = await load('src/utils/physics/errorAnalysis/monteCarlo.js');
const { trialCurve } = await load('src/utils/physics/errorAnalysis/mcTrial.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { monteCarloRequest, trialCurveRequest } = await mine('utils/physics/errorAnalysis/monteCarloRequest.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness, locked], i) => ({
    id: `${prefix}${i}`, material, thickness, locked: !!locked,
}));
const part = (name, front, extra = {}, back = []) => ({
    tfs_version: '1.0', id: `mc-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode: 'front_only', mfEvalMode: 'side',
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '', ...extra,
});
const qw = n => 550 / (4 * n);
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const mirror = Array.from({ length: 6 }, () => [['TiO2', qw(2.4)], ['SiO2', qw(1.46)]]).flat().reverse();
const zeroed = [['SiO2', 94], ['TiO2', 0], ['MgF2', 120, true], ['TiO2', 45], ['SiO2', 60]];

// A specification whose targets sit near the middle of what the trials give, so some trials pass
// each check and some fail it: the mean R over the visible band at most `reflectance`, T at 550 nm
// at least `transmittance`, at least `count` layers, and a check that is switched off.
const specFor = (reflectance, transmittance, count = 4) => [
    { id: 'q1', enabled: true, kind: 'R_AVG', aoi: 0, pol: 'avg', cmp: 'le', target: reflectance, tol: 0, lambdaStart: 450, lambdaEnd: 650, label: 'Visible R' },
    { id: 'q2', enabled: true, kind: 'T_AT', lambda: 550, aoi: 0, pol: 'avg', cmp: 'ge', target: transmittance, tol: 0 },
    { id: 'q3', enabled: true, kind: 'LAYER_COUNT', cmp: 'ge', target: count, tol: 0 },
    { id: 'q4', enabled: false, kind: 'T_AT', lambda: 600, aoi: 0, pol: 'avg', cmp: 'ge', target: 0.5, tol: 0 },
];
const spec = specFor(0.0038, 0.9985);
const environmentSpec = [
    { ...specFor(0.0396, 0)[0] },
    { ...specFor(0, 0.9978)[1], env: 'e2' },
    { ...specFor(0, 0)[2], env: 'e3' },
    { id: 'q5', enabled: true, kind: 'R_AT', lambda: 500, aoi: 0, pol: 'avg', cmp: 'le', target: 0.2, tol: 0, env: 'e4' },
    { ...specFor(0, 0)[3] },
];
const environments = [
    { id: 'base', name: 'Air' },
    { id: 'e2', name: 'Thicker TiO2', thicknessFactors: { 'builtin:TiO2': 1.03 } },
    { id: 'e3', name: 'Tantala and silica', materialSwaps: { 'builtin:TiO2': 'builtin:Ta2O5' }, substrate: { material: 'builtin:SiO2', thickness: 2 }, mfEvalMode: 'total' },
    { id: 'e4', name: 'Off', enabled: false, thicknessFactors: { 'builtin:SiO2': 0.97 } },
];
const withEnvironments = (design, list = environments) => ({ ...design, environments: list });
// A back coating of its own, which the total mode scores.
const both = part('both', ar4, { surfaceMode: 'both_independent', mfEvalMode: 'total' }, [['TiO2', 40], ['SiO2', 90], ['TiO2', 20]]);

const grid = { lambdaStart: 400, lambdaEnd: 700, lambdaStep: 10, theta: 0, polarization: 'avg' };
const CASES = [
    ['ar4, R, defaults and a specification', part('ar4', ar4, { qualifiers: spec }), grid,
        { char: 'R', nTrials: 40, seed: 12345, evaluateSpec: true, recordTrials: true }],
    ['ar4, thickness only, no specification', part('ar4', ar4), grid,
        { char: 'T', nTrials: 25, seed: 3, rmsRelPct: 2, rmsAbsNm: 0.4, corridorSigma: 2 }],
    ['mirror, uniform, T at 30 deg p', part('mirror', mirror), { ...grid, theta: 30, polarization: 'p' },
        { char: 'T', nTrials: 30, seed: 99, distribution: 'uniform', rmsAbsNm: 0.5, rmsRelPct: 0.5, recordTrials: true }],
    ['both coatings in total mode, truncated, index errors per layer', { ...both, qualifiers: specFor(0.336, 0.672) }, { ...grid, polarization: 's', theta: 20 },
        { char: 'A', nTrials: 24, seed: 777, evalMode: 'total', distribution: 'truncated', rmsRelPct: 1.5, rmsReN: 0.01, rmsImN: 0.002, evaluateSpec: true, recordTrials: true }],
    ['both coatings, front only scored, index errors per layer', both, grid,
        { char: 'R', nTrials: 12, seed: 5, evalMode: 'front', rmsReN: 0.02, recordTrials: true }],
    ['index errors per material and optical thickness kept', part('keep', mirror), grid,
        { char: 'R', nTrials: 20, seed: 21, rmsRelPct: 1, rmsReN: 0.02, rmsImN: 0.001, perMaterialErrors: true, keepOpticalThickness: true, recordTrials: true }],
    ['optical thickness kept per layer', part('keep2', ar4), grid,
        { char: 'T', nTrials: 14, seed: 8, rmsRelPct: 0, rmsReN: 0.03, keepOpticalThickness: true, recordTrials: true }],
    ['symmetric coating in total mode', part('sym', ar4, { surfaceMode: 'symmetric', mfEvalMode: 'total' }, [...ar4].reverse()), grid,
        { char: 'R', nTrials: 16, seed: 31, evalMode: 'total', recordTrials: true }],
    ['a zero layer and a locked one', { ...part('zero', zeroed), qualifiers: specFor(0.374, 0.9, 3).slice(0, 3) }, grid,
        { char: 'R', nTrials: 18, seed: 44, evaluateSpec: true, recordTrials: true }],
    ['reference wavelength 633', part('ref633', ar4, { referenceWavelength: 633 }), grid,
        { char: 'T', nTrials: 10, seed: 63, rmsReN: 0.015, keepOpticalThickness: true }],
    ['three environments with a specification', { ...withEnvironments(part('env', ar4)), qualifiers: environmentSpec }, grid,
        { char: 'R', nTrials: 20, seed: 12, evaluateSpec: true, recordTrials: true, rmsReN: 0.005, environments: ['base', 'e2', 'e3'] }],
    ['an environment that is off, shown', { ...withEnvironments(part('env2', ar4)), qualifiers: environmentSpec }, grid,
        { char: 'T', nTrials: 15, seed: 40, evaluateSpec: true, recordTrials: true, environments: ['base', 'e4'] }],
    ['environments, no specification', withEnvironments(part('env3', mirror)), { ...grid, theta: 15 },
        { char: 'R', nTrials: 12, seed: 9, recordTrials: true, environments: ['base', 'e2', 'e3'] }],
];

const plain = value => JSON.parse(JSON.stringify(value, (key, item) => (item === undefined ? null : item)));

const cases = [];
for (const [name, design, params, options] of CASES) {
    const request = monteCarloRequest(design, params, options);
    const expected = await runErrorAnalysisMC(design, params, designMaterialLookup(design), { ...options });
    cases.push({ name, request: plain(request), expected: plain(expected) });
}

// The curve of chosen trials of the runs above, in the environments that run lists.
const curves = [];
for (const [index, trial, environment] of [[0, 3, 'base'], [3, 5, 'base'], [5, 2, 'base'], [10, 4, 'e2'], [10, 6, 'e3'], [11, 2, 'e4'], [7, 1, 'base']]) {
    const [name, design, params, options] = CASES[index];
    const record = cases[index].expected.trials[trial];
    const input = { char: options.char, evalMode: options.evalMode ?? 'front', record, environment };
    const expected = trialCurve(design, params, designMaterialLookup(design), input);
    curves.push({
        name: `${name}, trial ${record.i}, ${environment}`,
        request: plain(trialCurveRequest(design, params, input)),
        expected: plain(expected),
    });
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify({ source: `TFStudio JavaScript ${jsVersion}`, cases, curves })}\n`);
console.log(`${cases.length} runs and ${curves.length} trial curves written to ${relative(REPO, OUT)}`);
