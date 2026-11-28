// Records what the JavaScript TFStudio's Stress window computes (computeStress of
// components/windows/analysis/stressAnalysis/model.js), into crates/tf-stress/tests/data/stress.json,
// so the Rust tests of tf-stress run without the JavaScript app.
//
//   node tools/reference/stress.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. The first case is
// the validation design of Essential Macleod's stress table; the others take away one constant at
// a time, put the coating on the back, on both faces, or mirror it, and change the run.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-stress', 'tests', 'data', 'stress.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { computeStress } = await load('src/components/windows/analysis/stressAnalysis/model.js');
const { MATERIALS, OPTICS, validationBack, validationDesign } = await load('tests/_stressValidation.mjs');

const without = (id, field, overrides = {}) => {
    const { [field]: absent, ...mechanical } = MATERIALS[id].mechanical;
    if (!Number.isFinite(absent)) throw new Error(`${id} states no ${field}`);
    return validationDesign({ materials: { ...MATERIALS, [id]: { ...MATERIALS[id], mechanical } }, ...overrides });
};
const { intrinsicStressMPa, ...unstressed } = MATERIALS['user_m:H'].mechanical;

const CASES = [
    ['macleod validation case', validationDesign(), 'front'],
    ['macleod run 2', validationDesign({
        stress: { temperatureC: 10, depositionTemperatureC: 5000 },
        substrate: { material: 'user_m:Sub', thickness: 40, diameterMm: 500 },
    }), 'front'],
    ['macleod run 3', validationDesign({
        stress: { temperatureC: -40, depositionTemperatureC: 5000 },
        substrate: { material: 'user_m:Sub', thickness: 40, diameterMm: 500 },
    }), 'front'],
    ['no stress block', validationDesign({ stress: undefined }), 'front'],
    ['stress block with one temperature', validationDesign({ stress: { depositionTemperatureC: 250 } }), 'front'],
    ['no diameter', validationDesign({ substrate: { material: 'user_m:Sub', thickness: 15 } }), 'front'],
    ['no thickness', validationDesign({ substrate: { material: 'user_m:Sub' } }), 'front'],
    ['material with no mechanical block', validationDesign({
        materials: { ...MATERIALS, 'user_m:L': { id: 'L', name: 'Unmeasured', ...OPTICS } },
    }), 'front'],
    ['fifth film states no stress', validationDesign({
        materials: { ...MATERIALS, 'user_m:U': { id: 'U', name: 'No stress', ...OPTICS, mechanical: unstressed } },
        frontLayers: [{ id: 'F0', material: 'user_m:U', thickness: 300 }, ...validationDesign().frontLayers],
    }), 'front'],
    ['H states no reference temperature', without('user_m:H', 'referenceTemperatureC'), 'front'],
    ['H states no Young modulus', without('user_m:H', 'youngsModulusGPa'), 'front'],
    ['H states no expansion', without('user_m:H', 'linearExpansionPerK'), 'front'],
    ['H states no Poisson ratio', without('user_m:H', 'poissonsRatio'), 'front'],
    ['H states no surface energy', without('user_m:H', 'surfaceEnergyJm2'), 'front'],
    ['substrate states no expansion', without('user_m:Sub', 'linearExpansionPerK'), 'front'],
    ['substrate states no modulus', without('user_m:Sub', 'youngsModulusGPa'), 'front'],
    ['substrate states no surface energy', without('user_m:Sub', 'surfaceEnergyJm2'), 'front'],
    ['no run, H without reference temperature', without('user_m:H', 'referenceTemperatureC', { stress: undefined }), 'front'],
    ['no run, substrate without expansion', without('user_m:Sub', 'linearExpansionPerK', { stress: undefined }), 'front'],
    ['silica substrate and films by three names', validationDesign({
        substrate: { material: 'SiO2', thickness: 1 },
        frontLayers: [
            { id: 'F1', material: 'user_m:H', thickness: 100 },
            { id: 'F2', material: 'builtin:SiO2', thickness: 100 },
            { id: 'F3', material: 'SiO2', thickness: 100 },
        ],
    }), 'front'],
    ['a layer with no material', validationDesign({
        frontLayers: [{ id: 'F0', thickness: 120 }, ...validationDesign().frontLayers],
    }), 'front'],
    ['back coating alone', validationDesign({
        surfaceMode: 'back_only', frontLayers: [], backLayers: validationBack(),
    }), 'back'],
    ['both faces, total', validationDesign({
        surfaceMode: 'both_independent', backLayers: validationBack().slice(0, 3),
    }), 'total'],
    ['both faces, front side only', validationDesign({
        surfaceMode: 'both_independent', backLayers: validationBack().slice(0, 3),
    }), 'front'],
    ['symmetric', validationDesign({ surfaceMode: 'symmetric', backLayers: [] }), 'total'],
    ['front_only scored as total', validationDesign({ backLayers: validationBack() }), 'total'],
    ['empty coating', validationDesign({ frontLayers: [] }), 'front'],
    ['zero thickness layer', validationDesign({
        frontLayers: [{ id: 'F0', material: 'user_m:H', thickness: 0 }, ...validationDesign().frontLayers],
    }), 'front'],
];

// The quantities the Rust analysis returns; matColorMap and the substrate's material bundle stay
// with the renderer.
function recorded(result) {
    const run = result.run && {
        temperatureC: result.run.temperatureC,
        depositionTemperatureC: result.run.depositionTemperatureC,
        substrateExpansionPerK: result.run.substrateExpansionPerK ?? null,
    };
    const { materialId, materialName, thicknessM, radiusM } = result.substrate;
    return JSON.parse(JSON.stringify({
        run, substrate: { materialId, materialName, thicknessM, radiusM }, sides: result.sides,
        bothSides: result.bothSides, rows: result.rows, whole: result.whole, missing: result.missing,
    }, (key, value) => (value === undefined ? null : value)));
}

const cases = CASES.map(([name, design, evalMode]) => ({
    name, evalMode, design: JSON.parse(JSON.stringify(design)), expected: recorded(computeStress(design, evalMode)),
}));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify({ source: `TFStudio JavaScript ${jsVersion}`, cases })}\n`);
console.log(`${cases.length} cases written to ${relative(REPO, OUT)}`);
