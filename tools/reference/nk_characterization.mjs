// Records what the JavaScript TFStudio's n,k Characterization window computes (characterizeFilm of
// utils/materials/characterization/nkFit.js, on the request characterizationRequest of the window's
// model.js builds) into crates/tf-nk/tests/data/characterization.json, so the Rust test of tf-nk runs
// the same requests and holds its fits to the JavaScript's.
//
// The measured curves are synthetic: each is the spectrum or Psi and Delta of a film whose n and k are
// known (filmSpectrum and filmEllipsometry of characterization/sampleSpectrum.js), the cases of the
// JavaScript app's tests/nk_characterization_synthetic.mjs and a few more for the paths it does not
// reach (a curve resampled onto another's grid, a clipped range, a grid finer than the ranking's).
//
//   node tools/reference/nk_characterization.mjs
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
const OUT = join(REPO, 'crates', 'tf-nk', 'tests', 'data', 'characterization.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { loadApp, shimBrowserGlobals } = await load('tests/_uiShim.mjs');
shimBrowserGlobals();
await loadApp();
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');
const { getMaterial } = await load('src/utils/materials/materialDatabase.js');
const { filmSpectrum, filmEllipsometry } = await load('src/utils/materials/characterization/sampleSpectrum.js');
const { evaluateComplexDispersionModel } = await load('src/utils/materials/dispersionFits.js');
const { characterizeFilm } = await load('src/utils/materials/characterization/nkFit.js');
const { sampleFromPortable } = await load('src/utils/materials/characterization/portableSample.js');
const { characterizationRequest } = await load('src/components/windows/dataExchange/nkCharacterization/model.js');

const grid = (start, end, step) => Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + step * i);
const lambdas = grid(400, 800, 4);
const metal = model => ({ getNK: nm => evaluateComplexDispersionModel(model, nm) });
const drude = metal({ kind: 'drude', epsilonInfinity: 3, plasmaEnergyEv: 8.8, drudeDampingEv: 0.1, oscillators: [] });
const lorentz = metal({
    kind: 'drude-lorentz', epsilonInfinity: 3, plasmaEnergyEv: 8.8, drudeDampingEv: 0.1,
    oscillators: [
        { strengthEv2: 5, resonanceEv: 2.7, dampingEv: 0.6 },
        { strengthEv2: 2, resonanceEv: 4.1, dampingEv: 0.9 },
    ],
});
const absorbingOxide = { getNK: nm => [getMaterial('Ta2O5').getNK(nm)[0], 3e-3 * Math.exp(-(nm - 400) / 108)] };
const films = {
    SiO2: [getMaterial('SiO2'), 'sellmeier'],
    MgF2: [getMaterial('MgF2'), 'cauchy'],
    TiO2: [getMaterial('TiO2'), 'cauchy'],
    Ta2O5: [getMaterial('Ta2O5'), 'cauchy'],
    'free electron': [drude, 'drude-lorentz'],
    'drude-lorentz': [lorentz, 'drude-lorentz'],
    absorbing: [absorbingOxide, 'cauchy'],
    Ag: [getMaterial('Ag'), 'drude-lorentz'],
};

// name, film, thickness nm, mode, and what else the case changes: hold (thickness held), substrate,
// conditions (aoi and pol per quantity), grid, a grid of its own for R, range (lambdaStart and
// lambdaEnd of the window), aoi, model, values (curves given outright), seen (the curves of a
// coating with no rear face).
const CASES = [
    ['SiO2 250 nm photometry', 'SiO2', 250, 'photometry'],
    ['SiO2 1200 nm photometry', 'SiO2', 1200, 'photometry'],
    ['MgF2 500 nm photometry', 'MgF2', 500, 'photometry'],
    ['TiO2 80 nm photometry', 'TiO2', 80, 'photometry'],
    ['TiO2 500 nm photometry', 'TiO2', 500, 'photometry'],
    ['SiO2 500 nm ellipsometry', 'SiO2', 500, 'ellipsometry'],
    ['TiO2 80 nm ellipsometry', 'TiO2', 80, 'ellipsometry'],
    ['Ta2O5 250 nm ellipsometry', 'Ta2O5', 250, 'ellipsometry'],
    ['SiO2 80 nm photometry held', 'SiO2', 80, 'photometry', { hold: true }],
    ['TiO2 80 nm photometry held', 'TiO2', 80, 'photometry', { hold: true }],
    ['Ta2O5 80 nm ellipsometry held', 'Ta2O5', 80, 'ellipsometry', { hold: true }],
    ['free electron 25 nm photometry', 'free electron', 25, 'photometry'],
    ['drude-lorentz 25 nm photometry held', 'drude-lorentz', 25, 'photometry', { hold: true }],
    ['drude-lorentz 35 nm ellipsometry', 'drude-lorentz', 35, 'ellipsometry'],
    ['free electron 500 nm ellipsometry, opaque', 'free electron', 500, 'ellipsometry'],
    ['absorbing 200 nm photometry held', 'absorbing', 200, 'photometry', { hold: true }],
    ['TiO2 400 nm on SiO2 held', 'TiO2', 400, 'photometry', { hold: true, substrate: 'SiO2' }],
    ['SiO2 250 nm, R and T at 60 degrees p', 'SiO2', 250, 'photometry', { conditions: { T: { aoi: 60, pol: 'p' }, R: { aoi: 60, pol: 'p' } } }],
    ['TiO2 250 nm, T normal and R at 45 degrees s', 'TiO2', 250, 'photometry', { conditions: { T: { aoi: 0, pol: 'avg' }, R: { aoi: 45, pol: 's' } } }],
    ['SiO2 80 nm photometry, thickness not determined', 'SiO2', 80, 'photometry'],
    ['MgF2 80 nm photometry held, lower branch', 'MgF2', 80, 'photometry', { hold: true }],
    ['TiO2 500 nm photometry on a 2 nm grid', 'TiO2', 500, 'photometry', { grid: grid(400, 800, 2) }],
    ['TiO2 300 nm, R on a grid of its own', 'TiO2', 300, 'photometry', { rGrid: grid(401, 799, 3) }],
    ['Ta2O5 600 nm photometry, range clipped', 'Ta2O5', 600, 'photometry', { range: [450, 750] }],
    ['silver 100 nm ellipsometry held from 300 nm', 'Ag', 100, 'ellipsometry', { hold: true, grid: grid(300, 800, 5), aoi: 65 }],
    ['TiO2 200 nm coating spectrum against a witness', 'TiO2', 200, 'photometry', { hold: true, seen: 'coating' }],
    ['impossible spectrum', 'TiO2', 200, 'photometry', { hold: true, values: { T: 2.5, R: 2.5 } }],
    ['range with too few points', 'TiO2', 200, 'photometry', { range: [500, 520] }],
    ['Psi and Delta at normal incidence', 'TiO2', 200, 'ellipsometry', { aoi: 0 }],
    ['no thickness held', 'TiO2', 200, 'photometry', { hold: true, thicknessNm: 0 }],
    ['TiO2 80 nm, transmittance alone', 'TiO2', 80, 'photometry', { only: ['T'] }],
];

const clean = (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? null : value);
const cases = [];
let totalMs = 0;
for (const [name, material, thickness, mode, extra = {}] of CASES) {
    const [film, model] = films[material];
    const ellipsometry = mode === 'ellipsometry';
    const substrate = extra.substrate || 'BK7';
    const at = extra.grid || lambdas;
    const base = {
        incident: getMaterial('Air'), substrate: getMaterial(substrate), exit: getMaterial('Air'),
        substrateThicknessMm: 1, geometry: ellipsometry ? 'coating' : (extra.seen || 'slab'),
        aoi: extra.aoi ?? (ellipsometry ? 70 : 0), pol: 'avg', deltaConvention: 'azzam',
    };
    const quantities = (extra.only || (ellipsometry ? ['PSI', 'DEL'] : ['T', 'R']));
    const curves = quantities.map((quantity) => {
        const x = quantity === 'R' && extra.rGrid ? extra.rGrid : at;
        const conditions = { ...base, lambdas: x, ...extra.conditions?.[quantity] };
        const measured = extra.values
            ? { [quantity]: x.map(() => extra.values[quantity]) }
            : (ellipsometry ? filmEllipsometry : filmSpectrum)(conditions, film, thickness);
        return {
            id: quantity, name: quantity, quantity, x, y: measured[quantity],
            xUnit: 'nm', yWasPercent: false, aoi: conditions.aoi, pol: conditions.pol, deltaConvention: 'azzam',
        };
    });
    const design = {
        incidentMedium: 'Air', exitMedium: 'Air', substrate: { material: substrate, thickness: 1 },
        surfaceMode: 'front_only', mfEvalMode: 'side', frontLayers: [], backLayers: [],
        measuredCurves: ellipsometry ? [] : curves,
        measuredEllipsometry: ellipsometry ? curves : [],
    };
    const settings = {
        measurementMode: mode, indexModel: model,
        transmittanceId: quantities.includes('T') ? 'T' : '', reflectanceId: quantities.includes('R') ? 'R' : '',
        psiId: 'PSI', deltaId: 'DEL', deltaConvention: 'azzam', fixThickness: !!extra.hold,
        thicknessNm: String(extra.thicknessNm ?? thickness * (extra.hold ? 1 : 0.95)),
        lambdaStart: extra.range?.[0] ?? '', lambdaEnd: extra.range?.[1] ?? '',
    };
    const prepared = characterizationRequest(design, settings);
    if (prepared.error) throw new Error(`${name}: the window refused the request: ${prepared.error}`);
    const progress = [];
    const started = performance.now();
    const result = characterizeFilm(
        { ...prepared.request, sample: sampleFromPortable(prepared.request.sample) },
        { onProgress: step => progress.push(step) });
    const ms = performance.now() - started;
    totalMs += ms;
    cases.push({
        name, request: prepared.request, progress, ms: Math.round(ms),
        expected: JSON.parse(JSON.stringify(result, clean)),
    });
    const said = result.error || `${result.thicknessStatus} ${result.thicknessNm.toFixed(2)} nm`;
    console.log(`  ${name}: ${said}, ${(ms / 1000).toFixed(1)} s`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/nk_characterization.mjs from TFStudio ${jsVersion}. characterizeFilm of ` +
        'utils/materials/characterization/nkFit.js on the request characterizationRequest of ' +
        `components/windows/dataExchange/nkCharacterization/model.js builds, curves of known films. WASM kernel ${tmmWasmActive()}.`,
    cases,
}, clean) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.length} cases, ${(totalMs / 1000).toFixed(0)} s in all`);
