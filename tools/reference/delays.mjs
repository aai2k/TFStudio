// Records what the JavaScript TFStudio's Group Delay window computes for the
// designs of its fixture corpus, into crates/tf-optics/tests/data/delays.json. The
// Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/delays.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is
// only read. Each design is loaded the way spectra.mjs loads it, under the variant
// with no catalogs, so the materials are the built-in library and the copies the
// file carries. Run spectra.mjs first for the design files.
//
// For each design, on the sides it has (front, back, whole part) and a few
// combinations of coefficient, polarization and angle:
//
//   points   phase, GD, GDD, TOD and |c|^2 at nine wavelengths of the fixture's
//            range, from gdGddPointEvaluator (spectrum.js), the window's own point
//            evaluation, with the material that a wavelength outside the data is
//            taken from
//   spectra  computeGdGddSpectrum over the first 100 nm of the range for three
//            designs: the grid the window builds, the unwrapped phase, GD, GDD, TOD,
//            CDC and |c|^2 on it
//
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
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'delays.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { gdGddPointEvaluator, computeGdGddSpectrum } =
    await load('src/components/windows/analysis/gdGddEvaluation/spectrum.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const nums = values => Array.from(values, num);

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

// What a design has, to choose the sides and the combinations.
const present = layers => (layers || []).filter(layer => layer.material && layer.thickness > 0).length > 0;

// Combinations by side: [target, polarization, which angle (0 = normal, 1 = the
// fixture's first oblique angle)].
const COMBINATIONS = {
    front: [['R', 'avg', 0], ['T', 's', 1], ['R', 'p', 1]],
    back: [['R', 'avg', 0], ['T', 'p', 1]],
    whole: [['T', 'avg', 0], ['T', 'p', 1]],
};

function valueOf(value) {
    return {
        valid: value.valid,
        reason: value.valid ? null : value.reason,
        phase_rad: num(value.phaseRad),
        gd_fs: num(value.gdFs),
        gdd_fs2: num(value.gddFs2),
        tod_fs3: num(value.todFs3),
        magnitude_squared: num(value.magnitudeSquared),
        substrate_phase_rad: num(value.substratePhaseRad),
        outside_range: value.outsideRange ?? null,
    };
}

function record(name, fixture, design) {
    const [from, to] = fixture.spectrum;
    const oblique = (fixture.angles || []).find(angle => angle > 0) ?? 30;
    const wavelengths = Array.from({ length: 9 }, (_, i) => from + (i + 0.37) / 9 * (to - from));
    const sides = [
        ...(present(design.frontLayers) ? ['front'] : []),
        ...(present(design.backLayers) ? ['back'] : []),
        ...(present(design.frontLayers) || present(design.backLayers) ? ['whole'] : []),
    ];
    const points = [];
    for (const side of sides) {
        for (const [target, polarization, which] of COMBINATIONS[side]) {
            const thetaDeg = which === 0 ? 0 : oblique;
            const { evaluateAt } = gdGddPointEvaluator(design, { side, target, polarization, thetaDeg });
            points.push({
                side, target, polarization, angle_deg: thetaDeg,
                wavelengths_nm: wavelengths,
                values: wavelengths.map(lambda => valueOf(evaluateAt(lambda))),
            });
        }
    }
    return { name, range_nm: [from, to], points };
}

function spectrumOf(name, fixture, design, side, target, polarization) {
    const [from] = fixture.spectrum;
    const options = {
        side, target, polarization, thetaDeg: 0, lambdaStart: from, lambdaEnd: from + 100, preview: false,
    };
    const raw = computeGdGddSpectrum(design, options);
    return {
        name, side, target, polarization, angle_deg: 0, lambda_start_nm: from, lambda_end_nm: from + 100,
        wavelengths_nm: nums(raw.lambda),
        phase_deg: nums(raw.phaseDeg),
        gd_fs: nums(raw.gd),
        gdd_fs2: nums(raw.gdd),
        tod_fs3: nums(raw.tod),
        cdc_fs_per_nm: nums(raw.cdc),
        magnitude_squared: nums(raw.magnitudeSquared),
        outside_range: raw.outsideRange,
        base_point_count: raw.basePointCount,
        adaptive_point_count: raw.adaptivePointCount,
        knots: raw.knotSamples.length,
    };
}

// Designs whose spectrum is recorded whole: a front coating, a back coating alone,
// and a part with both, whichever of the corpus has them first.
const SPECTRUM_OF = { front: 'front', back: 'back', whole: 'whole' };

const designs = [];
const spectra = [];
const wanted = new Set(Object.keys(SPECTRUM_OF));
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-delays-'));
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
            console.log(`  ${name}: ok`);
            const [side] = [...wanted].filter(s => (s === 'whole'
                ? present(design.frontLayers) && present(design.backLayers)
                : present(s === 'front' ? design.frontLayers : design.backLayers)));
            if (side && spectra.length < 3) {
                spectra.push(spectrumOf(name, fixture, design, side, side === 'whole' ? 'T' : 'R', 's'));
                wanted.delete(side);
            }
        } catch (error) {
            console.log(`  ${name}: error ${error.message}`);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/delays.mjs from TFStudio ${jsVersion}. The Group Delay window's point ` +
        `evaluation and spectrum (gdGddEvaluation/spectrum.js), WASM kernel ${tmmWasmActive()}, under each ` +
        'fixture\'s variant with no catalogs. Wavelengths in nm, angles in degrees, GD in fs, GDD in fs^2, TOD in fs^3.',
    designs,
    spectra,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${spectra.length} spectra`);
