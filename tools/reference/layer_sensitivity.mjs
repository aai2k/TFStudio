// Records what the JavaScript TFStudio's Layer Sensitivity ranking gives (computeLayerSensitivity of
// utils/physics/errorAnalysis/layerSensitivity.js), into crates/tf-merit/tests/data/
// layer_sensitivity.json, so the Rust tests of tf-merit's `layer_sensitivity` run without the
// JavaScript app.
//
//   node tools/reference/layer_sensitivity.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each design is
// ranked with each list of rows in each way the window asks: a step in percent or in nanometres,
// with the locked layers left out or in. A design with environments is ranked under each choice
// of environment, and the environments read are recorded with the ranking, built as the renderer
// of the Rust app builds them (app/src/utils/environments/environmentSensitivity.js).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'layer_sensitivity.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { computeLayerSensitivity } = await load('src/utils/physics/errorAnalysis.js');
const { makeOperand } = await load('src/utils/physics/optimizer.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { BASE_ENVIRONMENT, environmentDeposit, hasEnvironments, oneEnvironmentDesign } = await load('src/utils/environments/environments.js');
const { meritGroups, rowsScoredIn } = await load('src/utils/environments/environmentMerit.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix, locked = []) => list.map(([material, thickness], i) => ({
    id: `${prefix}${i}`, material, thickness, locked: locked.includes(i),
}));
const part = (name, surfaceMode, front, back, extra = {}) => ({
    tfs_version: '1.0', id: `sensitivity-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode: 'side',
    frontLayers: layers(front, 'f', extra.lockedFront), backLayers: layers(back, 'b', extra.lockedBack),
    referenceWavelength: 550, notes: '', ...extra.fields,
});

const qw = n => 550 / (4 * n);
const mirror = Array.from({ length: 4 }, () => [['TiO2', qw(2.4)], ['MgF2', qw(1.38)]]).flat();
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
const filter = [...mirror, ['SiO2', 2 * qw(1.46)], ...[...mirror].reverse()];
const thin = [['MgF2', 72], ['SiO2', 0.4], ['TiO2', 3]];

const row = (id, type, fields = {}) => makeOperand({ id, type, ...fields });
const band = { lambdaStart: 450, lambdaEnd: 650 };

// What a window shows for an antireflection coating, with a thickness bound that would dominate
// the ranking if the merit counted it.
const reflection = () => [
    row('rav', 'RAV', { lambdaStart: 400, lambdaEnd: 700, target: 0.0, weight: 2 }),
    row('t', 'T', { lambdaStart: 550, lambdaEnd: 550, target: 0.97 }),
    row('rmx', 'RMX', { ...band, target: 0.01 }),
    row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 40, weight: 1e-3 }),
    row('tt', 'TT', { target: 300, cmp: 'le', weight: 1e-6 }),
];
// A reflector, with rows of every family that reads the spectrum.
const reflector = () => [
    row('rav', 'RAV', { ...band, target: 0.99, weight: 3 }),
    row('tgt', 'TGT', { ...band, target: 0.01 }),
    row('tmn', 'TMN', { lambdaStart: 480, lambdaEnd: 620, target: 0, weight: 0.5 }),
    row('mxwr', 'MXWR', { lambdaStart: 400, lambdaEnd: 800, target: 550 }),
    row('tiw', 'TIW', { lambdaStart: 400, lambdaEnd: 700, target: 0.0, source: { id: 'D65' }, detector: { id: 'photopic' } }),
    row('off', 'TAV', { ...band, target: 0.5, enabled: false }),
    row('cons', 'CONS', { target: 2 }),
    row('rp', 'R', { lambdaStart: 550, lambdaEnd: 550, aoi: 30, pol: 'p', target: 0.99 }),
];
const none = () => [];

const environments = [
    { id: BASE_ENVIRONMENT, name: 'Dry' },
    { id: 'wet', name: 'Wet', thicknessFactors: { TiO2: 1.04, SiO2: 0.97 }, incidentMedium: 'Air' },
    { id: 'cold', name: 'Cold', enabled: false, thicknessFactors: { TiO2: 0.9 } },
    { id: 'hot', name: 'Hot', thicknessFactors: { SiO2: 1.08 } },
];
// Rows of an environment of their own, a row of every environment, and one for an environment
// that is off.
const environmentRows = () => [
    row('rav', 'RAV', { lambdaStart: 400, lambdaEnd: 700, target: 0 }),
    row('rwet', 'R', { lambdaStart: 600, lambdaEnd: 600, target: 0.01, env: 'wet' }),
    row('thot', 'TAV', { lambdaStart: 500, lambdaEnd: 600, target: 0.95, env: 'hot' }),
    row('tcold', 'TAV', { ...band, target: 0.5, env: 'cold' }),
    row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 99, target: 40, weight: 1e-3, env: 'wet' }),
];

const DESIGNS = [
    ['ar4', part('ar4', 'front_only', ar4, [], {}), reflection],
    ['ar4, a layer locked', part('ar4 locked', 'front_only', ar4, [], { lockedFront: [1] }), reflection],
    ['mirror', part('mirror', 'front_only', mirror, [], {}), reflector],
    ['filter', part('filter', 'front_only', filter, [], {}), reflector],
    ['both sides', part('both sides', 'both_independent', ar4, ar4.slice().reverse(), { lockedBack: [0] }), reflection],
    ['back only', part('back only', 'back_only', [], ar4, {}), reflection],
    ['symmetric', part('symmetric', 'symmetric', mirror, mirror.slice().reverse(), {}), reflector],
    ['front scored whole', part('front whole', 'front_only', ar4, [], { fields: { mfEvalMode: 'total' } }), reflection],
    ['very thin layers', part('thin', 'front_only', thin, [], {}), reflection],
    ['no rows', part('no rows', 'front_only', ar4, [], {}), none],
    ['environments', part('environments', 'both_independent', ar4, ar4.slice().reverse(), { fields: { environments } }), environmentRows],
];

const OPTIONS = [
    { mode: 'relative', relPct: 1 },
    { mode: 'absolute', absDeltaNm: 1 },
    { mode: 'relative', relPct: 5, includeLocked: true },
    { mode: 'absolute', absDeltaNm: 0.2, includeLocked: true },
    { mode: 'absolute', absDeltaNm: -2 },
];

// The environments a probe reads, as environmentSensitivity.js builds them.
function sensitivityEnvironments(design, operands, env, resolve) {
    if (!hasEnvironments(design)) return null;
    const front = design.frontLayers || [];
    const back = design.backLayers || [];
    const free = { back_only: back, both_independent: [...front, ...back] }[design.surfaceMode] ?? front;
    const ids = env === 'all' ? meritGroups(design, operands).filter(group => group.optical).map(group => group.id) : [env ?? BASE_ENVIRONMENT];
    return ids.map(id => {
        const deposit = environmentDeposit(design, id, resolve);
        const scored = new Set(rowsScoredIn(operands, id));
        return {
            design: oneEnvironmentDesign(design, id, resolve),
            rows: operands.flatMap((op, i) => (scored.has(op) ? [i] : [])),
            factors: free.map(layer => deposit(layer.material).factor),
        };
    });
}

const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);
const normalized = result => JSON.parse(JSON.stringify(result, (key, value) => clean(value)));

const cases = [];
for (const [name, design, makeRows] of DESIGNS) {
    const operands = makeRows();
    const withRows = { ...design, meritOperands: operands };
    const resolve = designMaterialLookup(withRows);
    const probes = hasEnvironments(withRows) ? ['all', 'wet', 'hot', undefined] : [undefined];
    for (const env of probes) {
        for (const options of OPTIONS) {
            const asked = { ...options, ...(env ? { env } : {}) };
            let expected;
            try { expected = normalized(computeLayerSensitivity(withRows, operands, resolve, asked)); } catch (e) { expected = { error: String(e.message) }; }
            cases.push({
                name: `${name}${env ? `, probe ${env}` : ''}`, design: withRows, operands, options: asked,
                environments: sensitivityEnvironments(withRows, operands, env, resolve), expected,
            });
        }
    }
    const own = cases.filter(c => c.name.startsWith(name));
    console.log(`  ${name}: ${own.length} runs, ${own.filter(c => c.expected.error).length} errors, mf0 ${own[0].expected.mf0}`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/layer_sensitivity.mjs from TFStudio ${jsVersion}. computeLayerSensitivity of ` +
        `utils/physics/errorAnalysis/layerSensitivity.js on designs built there. WASM kernel ${tmmWasmActive()}.`,
    cases,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
