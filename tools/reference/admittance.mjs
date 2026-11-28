// Records what the JavaScript TFStudio's admittance diagram computes, into
// crates/tf-optics/tests/data/admittance.json. The Rust tests read that file, so they
// run without the JavaScript app. The admittances of the kernel itself are recorded in
// the tmmcore repository, by rust/tools/reference/admittance.mjs.
//
//   node tools/reference/admittance.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read.
//
// What the file holds:
//     arcs     sampleArcAdaptive (admittanceDiagram/model.js) on layers chosen to be hard to
//              sample: a stack of mirror-like layers, absorbing ones, layers a half wave or
//              more thick, and a layer matching its surroundings
//     designs  buildDiagramData (model.js) for each design of the fixture corpus, on the
//              sides it has layers on: s and p together in the admittance plane at normal
//              incidence, and p in the reflection plane at the fixture's first oblique angle,
//              under the variant with no catalogs
//
// A value that is NaN or infinite in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OPTICS_DIR = join(REPO, 'crates', 'tf-optics', 'tests', 'data');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { buildDiagramData, sampleArcAdaptive } =
    await load('src/components/windows/analysis/admittanceDiagram/model.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const pair = ([re, im]) => [num(re), num(im)];
const source = `Written by tools/reference/admittance.mjs from TFStudio ${jsVersion}.`;

function write(path, value) {
    mkdirSync(dirname(path), { recursive: true });
    const text = JSON.stringify(value) + '\n';
    writeFileSync(path, text, 'utf8');
    console.log(`  ${relative(REPO, path)}  ${(text.length / 1024).toFixed(0)} KB`);
}

// ── The arc sampler ──────────────────────────────────────────────────────────

const arcInputs = [];
const add = (name, Y_R, eta, delta) => arcInputs.push({ name, y_r: Y_R, eta, delta });
// A quarter-wave stack of 1.38 and 2.3 on glass: each arc starts where the last ended.
add('low index on glass', [1.52, 0], [1.38, 0], [Math.PI / 2, 0]);
add('high index on low', [1.9044 / 1.52, 0], [2.3, 0], [Math.PI / 2, 0]);
add('half wave, glass substrate', [1.52, 0], [2.3, 0], [Math.PI, 0]);
add('three half turns', [1.52, 0], [1.46, 0], [3 * Math.PI, 0]);
add('matching the substrate', [1.46, 0], [1.46, 0], [Math.PI / 2, 0]);
add('mirror-like outer layer', [2.3 ** 8 / 1.52 ** 2, 0], [1.38, 0], [Math.PI / 2, 0]);
add('mirror-like, high', [3e6, 1e5], [1.38, 0], [Math.PI / 2, 0]);
add('absorbing film on glass', [1.52, 0], [3.2, -4.2], [1.1, 0.2]);
add('absorbing film, thick', [1.52, 0], [0.2, -3.5], [0.8, 1.9]);
add('evanescent layer', [0, 2.1], [0, 1.4], [0, 0.9]);
add('thin layer', [1.52, 0], [2.3, 0], [0.01, 0]);
add('zero thickness', [1.52, 0], [2.3, 0], [0, 0]);
add('start on the imaginary axis', [0, 2], [1.5, 0], [Math.PI / 2, 0]);
add('negative real start', [-1.2, 0.3], [1.8, 0], [2.4, 0]);
const arcs = arcInputs.map(input => {
    const { re, im } = sampleArcAdaptive(input.y_r, input.eta, input.delta);
    return { ...input, re: re.map(num), im: im.map(num) };
});
console.log(`  ${arcs.length} arcs, ${arcs.reduce((sum, a) => sum + a.re.length, 0)} points`);

// ── The designs of the corpus ────────────────────────────────────────────────

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const present = layers => (layers || []).length > 0;

function recordSeries(series) {
    return series.map(s => ({
        pol: s.pol, side: s.side, view: s.view, layers: s.N,
        y: s.Y.map(pair), eta0: pair(s.eta0), eta_s: pair(s.etaS),
        marks: { y0: pair(s.marks.Y0), eta0: pair(s.marks.eta0), eta_s: pair(s.marks.etaS) },
        arcs: s.arcs.map(a => ({
            k: a.k, layer_number: a.layerNum, material: a.material ?? null, re: a.re.map(num), im: a.im.map(num),
        })),
    }));
}

const designs = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-admittance-'));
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
        const lambda = design.referenceWavelength > 0 ? design.referenceWavelength : 550;
        const oblique = (fixture.angles || []).find(angle => angle > 0) ?? 40;
        const cases = [];
        try {
            for (const side of ['front', 'back']) {
                if (!present(side === 'front' ? design.frontLayers : design.backLayers)) continue;
                for (const [theta, pol, view] of [[0, 'avg', 'admittance'], [oblique, 'p', 'reflection']]) {
                    const series = buildDiagramData(design, { lambda_nm: lambda, theta_deg: theta, pol, side, view });
                    cases.push({
                        side, wavelength_nm: lambda, angle_deg: theta, polarization: pol, view,
                        series: series ? recordSeries(series) : null,
                    });
                }
            }
            designs.push({ name, cases });
            console.log(`  ${name}: ${cases.length} cases`);
        } catch (error) {
            console.log(`  ${name}: error ${error.message}`);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

write(join(OPTICS_DIR, 'admittance.json'), {
    source: `${source} sampleArcAdaptive and buildDiagramData of the admittance diagram window ` +
        '(admittanceDiagram/model.js). Admittances are in the diagram\'s convention, the imaginary part ' +
        'with the sign reversed.',
    arcs,
    designs,
});
