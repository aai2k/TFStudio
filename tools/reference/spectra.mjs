// Records what the JavaScript TFStudio's Optical Evaluation computes for every
// design file in its fixture corpus, and copies the files, so the Rust tests of
// tf-design and tf-optics run without the JavaScript app.
//
//   node tools/reference/spectra.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable.
// Everything there is only read; each design is loaded into a temporary data
// folder, the way the app starts.
//
// Each fixture is taken under its variant with no catalogs and no seeded
// libraries, so the materials are the built-in library and the copies the file
// carries, which is what the Rust code resolves.
//
// Files written:
//   crates/tf-design/tests/data/designs/<fixture>.tfs   the fixture file, byte for byte
//   crates/tf-design/tests/data/designs/manifest.json   what each fixture checks, and the
//                                                       fields a save must keep
//   crates/tf-optics/tests/data/spectra.json            R, T and A of each design
//                                                       in the three evaluation modes
//   crates/tf-optics/tests/data/grids.json              wavelength grids
//
// The spectra are the Optical Evaluation's own computation (opticalEvaluation/
// spectrum.js) for the front face alone, the back face alone and the whole part,
// without the illumination cone, at the wavelengths and angles listed in the file.
// A value that is NaN in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const DESIGN_DATA = join(REPO, 'crates', 'tf-design', 'tests', 'data', 'designs');
const OPTICS_DATA = join(REPO, 'crates', 'tf-optics', 'tests', 'data');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;
const provenance = `Written by tools/reference/spectra.mjs from TFStudio ${jsVersion}.`;

// The test helper installs the browser globals the renderer modules read, so it
// is imported before them.
const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { resolveEvalMode } = await load('src/utils/physics/optimizer.js');
const { buildLambdaGrid } = await load('src/utils/physics/thinFilmMath.js');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { computeOpticalSpectrum } = await load('src/components/windows/analysis/opticalEvaluation/spectrum.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const nums = values => Array.from(values, num);
const CURVES = ['R', 'T', 'A', 'Rs', 'Ts', 'As', 'Rp', 'Tp', 'Ap'];
const MODES = ['front', 'back', 'total'];

// The variant that needs no catalog on disk: the one the manifest gives no
// `catalogs` and no `seed`.
function bareVariant(fixture) {
    const found = Object.entries(fixture.variants).find(([, v]) => !v.catalogs && !v.seed);
    if (!found) throw new Error('a fixture has no variant without catalogs');
    return found[0];
}

// Fine enough to see the structure of a stack, coarse enough to keep the file small.
function gridOf([from, to]) {
    return { from, to, step: to - from > 300 ? 20 : 10 };
}

function modeResult(design, params, mode) {
    const data = computeOpticalSpectrum(design, params, mode);
    const angles = {};
    for (const series of data.series) {
        angles[series.theta] = Object.fromEntries(CURVES.map(key => [key, nums(series[key])]));
    }
    return { wavelengths_nm: nums(data.lambda), angles };
}

// One fixture as the app loads it, with what the app shows of it.
async function record(name, fixture) {
    const variant = bareVariant(fixture);
    const dir = join(FIXTURES, name);
    const files = readdirSync(dir).filter(file => file.endsWith('.tfs'));
    if (files.length !== 1) throw new Error(`${name}: one design file per fixture`);

    mkdirSync(DESIGN_DATA, { recursive: true });
    copyFileSync(join(dir, files[0]), join(DESIGN_DATA, `${name}.tfs`));

    const root = mkdtempSync(join(tmpdir(), 'tfs-spectra-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, files[0]), join(folder, files[0]));
        const started = await app.start();
        const ids = Object.keys(started.store);
        if (ids.length !== 1) throw new Error(`${name}: the app did not load the file`);
        const shown = withHerpinRecords(started.store[ids[0]]);
        // The Optical Evaluation of the design's own environment, no cone.
        const design = { ...shown, cone: undefined };

        const grid = gridOf(fixture.spectrum);
        const out = {
            fixture: name,
            variant,
            checks: fixture.checks,
            file: `${name}.tfs`,
            eval_mode: resolveEvalMode(shown),
            substrate: { material: shown.substrate.material, thickness_mm: shown.substrate.thickness ?? null },
            front_layers: shown.frontLayers.length,
            back_layers: shown.backLayers.length,
            grid,
            angles_deg: fixture.angles,
        };
        const unresolved = unresolvedMaterials(shown);
        if (unresolved.length) return { ...out, blocked: unresolved };
        const params = { lambdaStart: grid.from, lambdaEnd: grid.to, lambdaStep: grid.step, thetas: fixture.angles };
        try {
            const modes = Object.fromEntries(MODES.map(mode => [mode, modeResult(design, params, mode)]));
            return { ...out, wavelengths_nm: modes.front.wavelengths_nm, modes: Object.fromEntries(
                MODES.map(mode => [mode, modes[mode].angles])) };
        } catch (error) {
            return { ...out, error: error.message };
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
mkdirSync(DESIGN_DATA, { recursive: true });
copyFileSync(join(FIXTURES, 'manifest.json'), join(DESIGN_DATA, 'manifest.json'));
const designs = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    designs.push(await record(name, fixture));
    const last = designs[designs.length - 1];
    console.log(`  ${name}: ${last.blocked ? `blocked by ${last.blocked.join(', ')}` : last.error ? `error: ${last.error}` : 'ok'}`);
}

function write(path, value) {
    mkdirSync(dirname(path), { recursive: true });
    const text = JSON.stringify(value) + '\n';
    writeFileSync(path, text, 'utf8');
    console.log(`  ${relative(REPO, path)}  ${(text.length / 1024).toFixed(0)} KB`);
}

write(join(OPTICS_DATA, 'spectra.json'), {
    source: `${provenance} Spectra from the Optical Evaluation (opticalEvaluation/spectrum.js) of each fixture design ` +
        `under its variant with no catalogs, without the cone. WASM kernel ${tmmWasmActive()}. ` +
        'Wavelengths in nm, angles in degrees, R, T and A as fractions.',
    designs,
});

// ── Wavelength grids ───────────────────────────────────────────────────────

// Ranges and steps, including steps that do not divide the span, steps with
// binary residue, a span of one point and ones the grid builder refuses.
const GRID_CASES = [
    [400, 800, 5], [400, 800, 10], [300, 2500, 3], [2000, 2100, 0.01], [400, 700, 0.1],
    [380, 780, 2.5], [500, 500, 5], [500, 501, 5], [800, 400, 5], [400, 800, 0], [400, 800, -3],
    [400, 800, NaN], [200, 1200, 1], [0.1, 0.5, 0.1], [550, 550.0000001, 1],
];
write(join(OPTICS_DATA, 'grids.json'), {
    source: `${provenance} buildLambdaGrid from thinFilmMath.js.`,
    cases: GRID_CASES.map(([from, to, step]) => ({
        from, to, step: num(step), wavelengths_nm: nums(buildLambdaGrid(from, to, step)),
    })),
});
console.log('done');
