// Records what the JavaScript TFStudio's Inhomogeneities window computes (computeInhomogeneitySpectra
// of components/windows/analysis/inhomogeneities/model.js: the stack with graded interlayers
// inserted), into crates/tf-optics/tests/data/interlayer_spectrum.json, with the design the Rust
// app's renderer writes for the same interlayers (app/src/components/windows/analysis/
// inhomogeneities/model.js, `interlayerDesign`), so the Rust test of tf-optics reads that design,
// its mixed materials and all, and holds its spectrum to the JavaScript's.
//
//   node tools/reference/interlayer_spectrum.mjs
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
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'interlayer_spectrum.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { computeInhomogeneitySpectra } = await load('src/components/windows/analysis/inhomogeneities/model.js');
const { interlayerDesign } = await import(pathToFileURL(join(REPO, 'app', 'src', 'components', 'windows', 'analysis', 'inhomogeneities', 'model.js')).href);

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, surfaceMode, mfEvalMode, front, back) => ({
    tfs_version: '1.0', id: `interlayer-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode,
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '',
});
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const mirror = Array.from({ length: 4 }, () => [['TiO2', 57.3], ['SiO2', 94.2]]).flat();

const DESIGNS = [
    ['front', part('ar4', 'front_only', 'side', ar4, [])],
    ['front', part('mirror', 'front_only', 'side', mirror, [])],
    ['back', part('back only', 'back_only', 'side', [], ar4)],
    ['total', part('both sides', 'both_independent', 'total', ar4, ar4.slice().reverse())],
    ['total', part('symmetric mirror', 'symmetric', 'total', mirror, mirror.slice().reverse())],
];

const il = (afterIndex, thickness, profile = 'linear', slices = 10, enabled = true) => ({ afterIndex, thickness, profile, slices, enabled });
const INHOMOGENEITIES = [
    ['none', { interlayers: [], backInterlayers: [] }],
    ['one between layers', { interlayers: [il(1, 5)], backInterlayers: [] }],
    ['from the incident medium, parabolic', { interlayers: [il(-1, 8, 'parabolic')], backInterlayers: [] }],
    ['into the substrate, sigmoid in six', { interlayers: [il(3, 4, 'sigmoid', 6)], backInterlayers: [] }],
    ['every interface, exponential', { interlayers: [il(-1, 2, 'exponential'), il(0, 3, 'exponential'), il(1, 3, 'exponential'), il(2, 3, 'exponential'), il(3, 3, 'exponential')], backInterlayers: [] }],
    ['inverse parabolic, 25 slices', { interlayers: [il(0, 10, 'invParabolic', 25)], backInterlayers: [] }],
    ['an unknown profile is linear', { interlayers: [il(2, 6, 'nonsense')], backInterlayers: [] }],
    ['disabled and empty ones change nothing', { interlayers: [il(0, 5, 'linear', 10, false), il(1, 0), il(2, -3)], backInterlayers: [il(0, 0)] }],
    ['back side too', { interlayers: [il(1, 4)], backInterlayers: [il(-1, 5), il(2, 6, 'parabolic')] }],
    ['an interlayer past the last layer', { interlayers: [il(9, 4)], backInterlayers: [] }],
];
const ANGLES = [0, 35];
const GRID = { lambdaStart: 380, lambdaEnd: 900, lambdaStep: 13 };
const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);

const cases = [];
for (const [mode, design] of DESIGNS) {
    for (const [name, inh] of INHOMOGENEITIES) {
        for (const theta of ANGLES) {
            const params = { ...GRID, theta, polarization: 'avg' };
            let expected, built;
            try {
                expected = computeInhomogeneitySpectra(design, params, inh, mode).perturbed;
                built = interlayerDesign(design, inh);
            } catch (e) {
                expected = { error: String(e.message) };
            }
            cases.push({
                design: design.name, mode, inhomogeneity: name, theta, grid: GRID, interlayerDesign: built ?? null,
                expected: JSON.parse(JSON.stringify(expected, (key, value) => clean(value))),
            });
        }
    }
    console.log(`  ${design.name} (${mode}): ${cases.filter(c => c.design === design.name).length} spectra`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/interlayer_spectrum.mjs from TFStudio ${jsVersion}. computeInhomogeneitySpectra of ` +
        `components/windows/analysis/inhomogeneities/model.js on designs built there; the design with the interlayers is the Rust ` +
        `app's. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.filter(c => c.expected.error).length} errors`);
