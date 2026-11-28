// Records what the JavaScript TFStudio's Color Evaluation window computes for the
// designs of its fixture corpus, into app/src-tauri/tests/data/color_window.json. The
// Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/color_window.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is
// only read. Each design is loaded the way spectra.mjs loads it, under the variant
// with no catalogs and with no cone.
//
// For each design, three combinations of coefficient, polarization, angles, observer,
// illuminant and step: computeColorReports (colorEvaluation/colorModel.js), the colour
// of the spectrum on 380 to 780 nm at each angle, and the difference of each angle's
// colour from the first angle's (colorimetry/deltaE.js). A value that is NaN in
// JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'app', 'src-tauri', 'tests', 'data', 'color_window.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { resolveEvalMode } = await load('src/utils/physics/optimizer.js');
const { computeColorReports } = await load('src/components/windows/analysis/colorEvaluation/colorModel.js');
const { labDifference } = await load('src/utils/physics/colorimetry/deltaE.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const rgb = text => text.match(/\d+/g).map(Number);

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

function record(design, evalMode, combination) {
    const [characteristic, pol, thetas, observer, illuminant, step] = combination;
    let failure = null;
    const reports = computeColorReports({
        design, evalMode, characteristic, pol, thetas, observer, illuminant, step,
        setError: message => { failure = message; },
    });
    if (!reports) throw new Error(failure ?? 'no result');
    const first = reports[0].report;
    return {
        response: characteristic, polarization: pol, angles_deg: thetas, observer, illuminant, step_nm: step,
        reports: reports.map(({ theta, report: r }) => {
            const d = labDifference(first.Lab, r.Lab);
            return {
                angle_deg: theta,
                xyz: [r.XYZ.X, r.XYZ.Y, r.XYZ.Z],
                xy: [r.xy.x, r.xy.y],
                white: [r.white.X, r.white.Y, r.white.Z],
                lab: [r.Lab.L, r.Lab.a, r.Lab.b, r.Lab.C, r.Lab.h],
                luv: [r.Luv.L, r.Luv.u, r.Luv.v, r.Luv.C, r.Luv.h, r.Luv.s],
                hunter: [r.Hunter.L, r.Hunter.a, r.Hunter.b],
                uv_prime: [r.uvP.up, r.uvP.vp],
                uv_1960: [r.uv60.u, r.uv60.v],
                dominant_nm: num(r.dom.dom ?? NaN),
                complementary_nm: num(r.dom.comp ?? NaN),
                purity: r.dom.purity,
                cct_k: num(r.cct.cct),
                duv: num(r.cct.duv),
                swatch: rgb(r.rgb),
                difference: [d.dL, d.da, d.db, d.dEab, d.dE00],
            };
        }),
    };
}

const designs = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-color-'));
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
        const evalMode = resolveEvalMode(design);
        const oblique = (fixture.angles || []).find(angle => angle > 0) ?? 30;
        try {
            const cases = [
                ['R', 'avg', [0, oblique], '2', 'D65', 5],
                ['T', 'p', [oblique], '10', 'A', 2.5],
                ['R', 's', [0, 45], '2', 'D50', 0.5],
            ].map(combination => record(design, evalMode, combination));
            designs.push({ name, mode: evalMode, cases });
            console.log(`  ${name}: ${evalMode}, ${cases.length} cases`);
        } catch (error) {
            console.log(`  ${name}: error ${error.message}`);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/color_window.mjs from TFStudio ${jsVersion}. computeColorReports of the ` +
        'Color Evaluation window (colorEvaluation/colorModel.js) under each fixture\'s variant with no catalogs and no ' +
        'cone. Rows of numbers: xyz, xy, white, lab (L, a, b, C, h), luv (L, u, v, C, h, s), hunter, uv_prime, uv_1960, ' +
        'difference (dL, da, db, dEab, dE00) against the first angle.',
    designs,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs`);
