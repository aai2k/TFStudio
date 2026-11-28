// Records what the JavaScript TFStudio's Group Delay / GDD window computes in whole for the
// designs of its fixture corpus, into crates/tf-optics/tests/data/gd_gdd_window.json: the
// grid with a sample on every table knot, the one-sided values at each knot, the
// continuity order and the dispersion models the window lists. The Rust tests read that
// file, so they run without the JavaScript app.
//
//   node tools/reference/gd_gdd_window.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each design is loaded the way spectra.mjs loads it, under the variant with no
// catalogs, so the materials are the built-in library and the copies the file carries.
//
// For each design, over the fixture's whole range: its first coating side at normal
// incidence for natural light, and the whole part in p light at the fixture's oblique angle
// when it has coatings on both sides. A spectrum holds its wavelengths in full and its
// values at the knots, the ends and every 25th point, to keep the file small. A value that
// is NaN in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'gd_gdd_window.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { computeGdGddSpectrum } = await load('src/components/windows/analysis/gdGddEvaluation/spectrum.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const present = layers => (layers || []).filter(layer => layer.material && layer.thickness > 0).length > 0;

function record(name, design, side, target, polarization, thetaDeg, [from, to]) {
    const raw = computeGdGddSpectrum(design, {
        side, target, polarization, thetaDeg, lambdaStart: from, lambdaEnd: to, preview: false,
    });
    const at = new Set([0, raw.lambda.length - 1, ...raw.knotSamples.map(s => s.index)]);
    for (let i = 0; i < raw.lambda.length; i += 25) at.add(i);
    const indices = [...at].sort((a, b) => a - b);
    const pick = values => indices.map(i => num(values[i]));
    return {
        name, side, target, polarization, angle_deg: thetaDeg, lambda_start_nm: from, lambda_end_nm: to,
        wavelengths_nm: raw.lambda,
        base_point_count: raw.basePointCount,
        adaptive_point_count: raw.adaptivePointCount,
        phase_continuous_order: raw.phaseContinuousOrder,
        models: raw.modelEntries.map(entry => ({
            key: entry.key, material: entry.material, role: entry.role, parts: entry.parts,
        })),
        invalid: raw.invalid.map(point => ({ wavelength_nm: point.wavelengthNm, reason: point.reason })),
        indices,
        phase_deg: pick(raw.phaseDeg),
        gd_fs: pick(raw.gd),
        gdd_fs2: pick(raw.gdd),
        tod_fs3: pick(raw.tod),
        cdc_fs_per_nm: pick(raw.cdc),
        magnitude_squared: pick(raw.magnitudeSquared),
        outside_range: indices.map(i => raw.outsideRange[i]),
        knots: raw.knotSamples.map(s => ({
            index: s.index, wavelength_nm: s.wavelengthNm,
            gd_fs: s.gd.map(num), gdd_fs2: s.gdd.map(num), tod_fs3: s.tod.map(num), cdc_fs_per_nm: s.cdc.map(num),
        })),
    };
}

const spectra = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-gdwin-'));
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
        const oblique = (fixture.angles || []).find(angle => angle > 0) ?? 30;
        const front = present(design.frontLayers);
        const back = present(design.backLayers);
        const cases = [];
        if (front) cases.push(['front', 'R', 'avg', 0]);
        else if (back) cases.push(['back', 'R', 'avg', 0]);
        if (front && back) cases.push(['whole', 'T', 'p', oblique]);
        for (const [side, target, polarization, theta] of cases) {
            try {
                const entry = record(name, design, side, target, polarization, theta, fixture.spectrum);
                spectra.push(entry);
                console.log(`  ${name} ${side}: ${entry.wavelengths_nm.length} points, ${entry.knots.length} knots, order ${entry.phase_continuous_order}`);
            } catch (error) {
                console.log(`  ${name} ${side}: error ${error.message}`);
            }
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/gd_gdd_window.mjs from TFStudio ${jsVersion}. computeGdGddSpectrum of the ` +
        `Group Delay / GDD window (gdGddEvaluation/spectrum.js), WASM kernel ${tmmWasmActive()}, under each ` +
        'fixture\'s variant with no catalogs. Values at `indices` of `wavelengths_nm`. Wavelengths in nm, GD in fs, ' +
        'GDD in fs^2, TOD in fs^3, CDC in fs/nm.',
    spectra,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${spectra.length} spectra`);
