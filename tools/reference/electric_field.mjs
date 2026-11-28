// Records what the JavaScript TFStudio's Electric Field window computes for the
// designs of its fixture corpus, into crates/tf-optics/tests/data/electric_field.json.
// The Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/electric_field.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is
// only read. Each design is loaded the way spectra.mjs loads it, under the variant
// with no catalogs. Run spectra.mjs first for the design files.
//
// For each design, on the sides it has layers on, at three combinations of
// wavelength, angle and polarization: computeProfile (eFieldEvaluation/
// profileModel.js) at 10 samples a layer, with the field of each polarization, the
// mean of s and p, the incident index, the layers that take part and the wavelength
// the depth axes are read at. A value that is NaN in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'electric_field.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { computeProfile } = await load('src/components/windows/analysis/eFieldEvaluation/profileModel.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const nums = values => Array.from(values, num);
const POINTS_PER_LAYER = 10;

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const present = layers => (layers || []).filter(layer => layer.material && layer.thickness > 0).length > 0;

function profileOf(p) {
    if (!p) return null;
    return {
        z_nm: nums(p.z),
        e2: nums(p.e2),
        e2_tangential: nums(p.e2Tangential),
        e2_normal: nums(p.e2Normal),
        layer_bounds_nm: nums(p.layerBounds),
        layer_count: p.nLayers,
    };
}

function record(name, fixture, design) {
    const [from, to] = fixture.spectrum;
    const oblique = (fixture.angles || []).find(angle => angle > 0) ?? 30;
    const mid = from + 0.41 * (to - from);
    const combos = [
        [mid, 0, 'avg'],
        [from + 0.77 * (to - from), oblique, 'p'],
        [from + 0.13 * (to - from), oblique, 's'],
    ];
    const cases = [];
    for (const side of ['front', 'back']) {
        if (!present(side === 'front' ? design.frontLayers : design.backLayers)) continue;
        for (const [lambda, theta, pol] of combos) {
            const result = computeProfile(design, { lambda, theta, pol, side, pointsPerLayer: POINTS_PER_LAYER });
            if (!result) continue;
            cases.push({
                side, wavelength_nm: lambda, angle_deg: theta, polarization: pol,
                s: profileOf(result.s), p: profileOf(result.p), avg: profileOf(result.avg),
                incident_index: num(result.incidentIndex),
                reference_nm: result.refLambda,
                layers: result.validLayers.map(l => ({
                    material_id: l.materialId, thickness_nm: l.d, reference_index: num(l.nRef),
                })),
            });
        }
    }
    return { name, cases };
}

const designs = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-field-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const ids = Object.keys(started.store);
        const shown = withHerpinRecords(started.store[ids[0]]);
        if (unresolvedMaterials(shown).length) { console.log(`  ${name}: unresolved materials`); continue; }
        const design = { ...shown, cone: undefined };
        try {
            designs.push(record(name, fixture, design));
            console.log(`  ${name}: ${designs[designs.length - 1].cases.length} profiles`);
        } catch (error) {
            console.log(`  ${name}: error ${error.message}`);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/electric_field.mjs from TFStudio ${jsVersion}. computeProfile of the ` +
        `Electric Field window (eFieldEvaluation/profileModel.js) at ${POINTS_PER_LAYER} samples a layer, under each ` +
        'fixture\'s variant with no catalogs. Depth and wavelength in nm, angles in degrees, fields as fractions of the incident |E|^2.',
    designs,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs`);
