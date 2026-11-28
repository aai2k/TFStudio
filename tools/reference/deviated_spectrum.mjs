// Records what the JavaScript TFStudio's Systematic Deviations window computes (computeDeviatedSpectrum
// of utils/physics/systematicDeviations/spectrum.js), into crates/tf-optics/tests/data/
// deviated_spectrum.json, with the design the Rust app's renderer writes for the same deviation
// (app/src/utils/physics/systematicDeviations/perturb.ts, `deviatedDesign`), so the Rust test of
// tf-optics reads that design, shifted materials and all, and holds its spectrum to the JavaScript's.
//
//   node tools/reference/deviated_spectrum.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'deviated_spectrum.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { computeDeviatedSpectrum } = await load('src/utils/physics/systematicDeviations.js');
const { emptyDeviation } = await load('src/utils/physics/systematicDeviations.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
// Compile the renderer's TypeScript with the reference checkout's esbuild.
const { buildSync } = createRequire(join(JS_DIR, 'package.json'))('esbuild');
const { outputFiles } = buildSync({
    entryPoints: [join(REPO, 'app/src/utils/physics/systematicDeviations/perturb.ts')],
    bundle: true, platform: 'node', format: 'esm', write: false,
});
const { deviatedDesign } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, surfaceMode, mfEvalMode, front, back, extra = {}) => ({
    tfs_version: '1.0', id: `deviated-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode,
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '', ...extra,
});
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const mirror = Array.from({ length: 5 }, () => [['TiO2', 57.3], ['SiO2', 94.2]]).flat();

const DESIGNS = [
    ['front', 'front', part('ar4', 'front_only', 'side', ar4, [])],
    ['front', 'front', part('mirror', 'front_only', 'side', mirror, [])],
    ['back', 'back', part('back only', 'back_only', 'side', [], ar4)],
    ['total', 'total', part('both sides', 'both_independent', 'total', ar4, ar4.slice().reverse())],
    ['total', 'total', part('whole part, front only', 'front_only', 'total', mirror, [])],
];

const dev = (changes = {}) => ({ ...emptyDeviation(), ...changes });
const DEVIATIONS = [
    ['none', dev()],
    ['scale 1.03', dev({ globalThicknessScale: 1.03 })],
    ['offset +3 nm', dev({ globalThicknessOffset: 3 })],
    ['offset -200 nm clamps to zero', dev({ globalThicknessOffset: -200 })],
    ['offset 0.05 quarter waves', dev({ globalThicknessOffset: 0.05, globalThicknessOffsetUnit: 'qw' })],
    ['offset 4 nm of optical thickness', dev({ globalThicknessOffset: 4, globalThicknessOffsetUnit: 'ot' })],
    ['dn 0.02', dev({ globalDeltaN: 0.02 })],
    ['dn -0.03 dk 0.002', dev({ globalDeltaN: -0.03, globalDeltaK: 0.002 })],
    ['dk -0.5 holds k at zero', dev({ globalDeltaK: -0.5 })],
    ['per material', dev({
        perMaterial: {
            TiO2: { dn: -0.03, dk: 0.001, dScale: 0.97, dOffset: 2, dOffsetUnit: 'nm' },
            SiO2: { dn: 0.01, dk: 0, dScale: 1.01, dOffset: 0.02, dOffsetUnit: 'qw' },
        },
    })],
    ['global and per material', dev({
        globalDeltaN: 0.01, globalThicknessScale: 0.99, globalThicknessOffset: -1,
        perMaterial: { TiO2: { dn: 0.02, dk: 0.0005, dScale: 1.02, dOffset: 1, dOffsetUnit: 'nm' } },
    })],
    ['media', dev({
        perMaterial: {
            BK7: { dn: 0.01, dk: 0.0001, dScale: 1, dOffset: 0, dOffsetUnit: 'nm' },
            Air: { dn: 0.0003, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: 'nm' },
        },
    })],
];
const ANGLES = [0, 40];

const GRID = { lambdaStart: 380, lambdaEnd: 900, lambdaStep: 13 };
const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);

const cases = [];
for (const [mode, label, design] of DESIGNS) {
    for (const [name, deviation] of DEVIATIONS) {
        for (const theta of ANGLES) {
            const params = { ...GRID, theta, polarization: 'avg' };
            const resolveMat = designMaterialLookup(design);
            let expected, deviated;
            try {
                expected = computeDeviatedSpectrum(design, params, deviation, mode, resolveMat);
                deviated = deviatedDesign(design, deviation, resolveMat);
            } catch (e) {
                expected = { error: String(e.message) };
            }
            cases.push({
                design: design.name, mode, deviation: name, theta, grid: GRID,
                deviatedDesign: deviated ?? null,
                expected: JSON.parse(JSON.stringify(expected, (key, value) => clean(value))),
            });
        }
    }
    console.log(`  ${design.name} (${label}): ${cases.filter(c => c.design === design.name).length} spectra`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/deviated_spectrum.mjs from TFStudio ${jsVersion}. computeDeviatedSpectrum of ` +
        `utils/physics/systematicDeviations/spectrum.js on designs built there; the deviated design is the Rust ` +
        `app's. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.filter(c => c.expected.error).length} errors`);
