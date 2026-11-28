// Records what the JavaScript TFStudio's Roughness / Scattering window computes (calculateRoughness of
// components/windows/analysis/roughnessScattering/model.js: the specular R and T with every rough
// interface made a transition layer), into crates/tf-optics/tests/data/roughness_spectrum.json, with
// the designs the Rust app's renderer asks the backend for (app/src/components/windows/analysis/
// roughnessScattering/model.js, `roughnessRequest`: the design, the rough design with 16 graded
// sub-layers per short-range interface, and with 32), so the Rust test of tf-optics reads them, the
// mixed and scatter-layer materials and all, and holds the combined spectrum to the JavaScript's.
//
//   node tools/reference/roughness_spectrum.mjs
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
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'roughness_spectrum.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { calculateRoughness } = await load('src/components/windows/analysis/roughnessScattering/model.js');
const { roughnessRequest } = await import(pathToFileURL(join(REPO, 'app', 'src', 'components', 'windows', 'analysis', 'roughnessScattering', 'model.js')).href);

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, surfaceMode, mfEvalMode, front, back) => ({
    tfs_version: '1.0', id: `rough-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode,
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '',
});
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const mirror = Array.from({ length: 4 }, () => [['TiO2', 57.3], ['SiO2', 94.2]]).flat();
const withZero = [['SiO2', 94], ['TiO2', 0], ['SiO2', 31], ['TiO2', 13]];

const DESIGNS = [
    ['front', part('ar4', 'front_only', 'side', ar4, [])],
    ['front', part('mirror', 'front_only', 'side', mirror, [])],
    ['front', part('a zero layer', 'front_only', 'side', withZero, [])],
    ['back', part('back only', 'back_only', 'side', [], ar4)],
    ['total', part('both sides', 'both_independent', 'total', ar4, ar4.slice().reverse())],
    ['total', part('front coated only', 'front_only', 'total', mirror, [])],
];

const spec = (extra = {}) => ({
    mode: 'uniform', sigma: 1.0, range: 'long', sigmas: [], backSigmas: [], ranges: [], backRanges: [], ...extra,
});
const ROUGHNESS = [
    ['none', spec({ sigma: 0 })],
    ['uniform long 3 nm', spec({ sigma: 3, range: 'long' })],
    ['uniform short 2 nm', spec({ sigma: 2, range: 'short' })],
    ['per interface, short and long', spec({
        mode: 'perInterface', sigma: 1.5, range: 'long',
        sigmas: [2, 0, 3, 4, 1], ranges: ['short', 'long', 'short', 'long', 'short'],
        backSigmas: [1, 2, 0, 3, 1], backRanges: ['long', 'short', 'long', 'short', 'long'],
    })],
    ['sigma that thins layers', spec({ sigma: 9, range: 'short' })],
    ['long and large', spec({ sigma: 12, range: 'long' })],
];
const ANGLES = [0, 35];
const GRID = { lambdaStart: 380, lambdaEnd: 900, lambdaStep: 13 };
const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);

const cases = [];
for (const [mode, design] of DESIGNS) {
    for (const [name, rough] of ROUGHNESS) {
        for (const theta of ANGLES) {
            const params = { ...GRID, theta, polarization: 'avg' };
            const { data, error } = calculateRoughness({ design, params, rough, evalMode: mode });
            const built = roughnessRequest({ design, params, rough, evalMode: mode });
            cases.push({
                design: design.name, mode, roughness: name, theta, grid: GRID,
                designs: built.request.designs, short: built.meta.short,
                expected: JSON.parse(JSON.stringify(error ? { error } : { ...data, specular: undefined, ideal: undefined, R: data.specular.R, T: data.specular.T, Rs: data.specular.Rs, Ts: data.specular.Ts, Rp: data.specular.Rp, Tp: data.specular.Tp }, (key, value) => clean(value))),
            });
        }
    }
    console.log(`  ${design.name} (${mode}): ${cases.filter(c => c.design === design.name).length} spectra`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/roughness_spectrum.mjs from TFStudio ${jsVersion}. calculateRoughness of ` +
        `components/windows/analysis/roughnessScattering/model.js on designs built there; the designs asked of the backend are the Rust ` +
        `app's. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.filter(c => c.expected.error).length} errors`);
