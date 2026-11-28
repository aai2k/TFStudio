// Records what the JavaScript TFStudio's Ellipsometry window computes for the designs of
// its fixture corpus, into crates/tf-optics/tests/data/ellipsometry.json. The Rust tests
// read that file, so they run without the JavaScript app.
//
//   node tools/reference/ellipsometry.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each design is loaded the way spectra.mjs loads it, under the variant with no
// catalogs and with no cone. Run spectra.mjs first for the design files.
//
// For each design, on each side that has a layer of positive thickness, six sweeps:
// computeEllipsometrySweep (ellipsometryEvaluation/spectrum.js), Psi and Delta against
// wavelength at one angle and against the angle at one wavelength, in both conventions of
// Delta, with the window's own clamping of the angles (a range given backwards, a step
// wider than the range, an end past 89.5 degrees). A value that is NaN in JavaScript is
// written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'ellipsometry.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { computeEllipsometrySweep } = await load('src/components/windows/analysis/ellipsometryEvaluation/spectrum.js');
const { sideHasLayers } = await load('src/components/windows/analysis/ellipsometryEvaluation/model.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const nums = values => Array.from(values, num);

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

function sweep(design, options) {
    const result = computeEllipsometrySweep(design, options);
    return { ...options, x: nums(result.x), psi_deg: nums(result.psi), delta_deg: nums(result.delta) };
}

const designs = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-ellipsometry-'));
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
        const lambdaNm = design.referenceWavelength > 0 ? design.referenceWavelength : 550;
        const sweeps = [];
        try {
            for (const side of ['front', 'back']) {
                if (!sideHasLayers(design, side)) continue;
                const spectral = { mode: 'spectral', side };
                const angular = { mode: 'angular', side, lambdaNm };
                sweeps.push(
                    sweep(design, { ...spectral, lambdaStart: 400, lambdaEnd: 800, lambdaStep: 25, thetaDeg: 65, deltaConvention: 'azzam' }),
                    // A range given backwards.
                    sweep(design, { ...spectral, lambdaStart: 700, lambdaEnd: 450, lambdaStep: 50, thetaDeg: 50, deltaConvention: 'reversed' }),
                    sweep(design, { ...angular, angleStart: 40, angleEnd: 85, angleStep: 5, deltaConvention: 'reversed' }),
                    sweep(design, { ...angular, angleStart: 45, angleEnd: 80, angleStep: 0.5, deltaConvention: 'azzam' }),
                    // A range given backwards, a step wider than it, an end past the limit.
                    sweep(design, { ...angular, angleStart: 85, angleEnd: 40, angleStep: 100, deltaConvention: 'azzam' }),
                    sweep(design, { ...angular, angleStart: 10, angleEnd: 120, angleStep: 17.3, deltaConvention: 'reversed' }),
                );
            }
            designs.push({ name, sweeps });
            console.log(`  ${name}: ${sweeps.length} sweeps`);
        } catch (error) {
            console.log(`  ${name}: error ${error.message}`);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/ellipsometry.mjs from TFStudio ${jsVersion}. computeEllipsometrySweep of the ` +
        'Ellipsometry window (ellipsometryEvaluation/spectrum.js) under each fixture\'s variant with no catalogs and no ' +
        'cone. Wavelengths in nm, angles and Psi and Delta in degrees; x is the wavelengths or the angles of the sweep.',
    designs,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs`);
