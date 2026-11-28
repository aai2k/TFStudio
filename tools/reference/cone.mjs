// Records what the JavaScript TFStudio's cone-angle averaging (utils/physics/optimizer/coneAngle/)
// computes, into crates/tf-optics/tests/data/cone.json, so the Rust tests of tf-optics's `cone`
// module run without the JavaScript app.
//
//   node tools/reference/cone.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read.
//
// Three kinds of record:
//   nodes     coneNodes for a cone spec, an axis angle and a rule count
//   resolved  resolveConeNodes on a closed-form quantity of the angle: the count it settles on,
//             the nodes it keeps and the average over them
//   spectra   computeOpticalSpectrum (opticalEvaluation/spectrum.js) of designs lit by a cone,
//             the Optical Evaluation of the design's own cone, with the design as written
//
// A number that is not finite is written as null.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'cone.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { makeConeSpec, coneNodes, resolveConeNodes, CONE_AVERAGE_TOLERANCE } = await load('src/utils/physics/optimizer.js');
const { computeOpticalSpectrum } = await load('src/components/windows/analysis/opticalEvaluation/spectrum.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const nums = values => Array.from(values, num);
const DEG = Math.PI / 180;

// ── Nodes ──────────────────────────────────────────────────────────────────

const TABLE = [
    { theta: 0, intensity: 100 }, { theta: 6, intensity: 80 }, { theta: 14, intensity: 20 }, { theta: 25, intensity: 5 },
];
const CONES = {
    uniform12: { enabled: true, halfAngleDeg: 12 },
    uniform3: { enabled: true, halfAngleDeg: 3 },
    uniform60: { enabled: true, halfAngleDeg: 60 },
    pastGrazing: { enabled: true, halfAngleDeg: 100 },
    lambertian20: { enabled: true, halfAngleDeg: 20, distribution: 'lambertian' },
    user20: { enabled: true, halfAngleDeg: 20, distribution: 'user', userTable: TABLE },
    userUnsorted: { enabled: true, halfAngleDeg: 12, distribution: 'user', userTable: [TABLE[2], TABLE[0], TABLE[1]] },
    na: { enabled: true, na: 0.25 },
    naInGlass: { enabled: true, na: 0.4, n0: 1.5 },
    fNumber: { enabled: true, fNumber: 2.5, distribution: 'lambertian' },
    grid9: { enabled: true, halfAngleDeg: 12, gridPoints: 9 },
};
const AXES = [0, 5, 12, 30, 60, 85];
const COUNTS = [2, 8, 15, 30];
// The top of the node count rule, on the two cones with the most structure.
const LARGEST = { uniform12: [0, 30], user20: [0, 30] };

const nodes = [];
for (const [name, raw] of Object.entries(CONES)) {
    const spec = makeConeSpec(raw);
    for (const axis of AXES) {
        const counts = LARGEST[name]?.includes(axis) ? [...COUNTS, 480] : COUNTS;
        for (const count of [undefined, ...counts]) {
            nodes.push({
                cone: name, spec: raw, axis_deg: axis, count: count ?? null,
                nodes: coneNodes(spec, axis, count).map(n => ({ aoi_deg: n.aoiDeg, weight: n.weight })),
            });
        }
    }
}
// Inactive specs: the axis ray alone.
for (const [name, raw] of Object.entries({ disabled: { enabled: false, halfAngleDeg: 10 }, flat: { enabled: true, halfAngleDeg: 0 } })) {
    nodes.push({ cone: name, spec: raw, axis_deg: 25, count: null,
        nodes: coneNodes(makeConeSpec(raw), 25).map(n => ({ aoi_deg: n.aoiDeg, weight: n.weight })) });
}
console.log(`  ${nodes.length} node sets`);

// ── The node count rule ────────────────────────────────────────────────────

// Quantities of the angle of incidence in degrees, in closed form.
const QUANTITIES = {
    cosine: a => Math.cos(a * DEG),
    smooth: a => 0.9 + 0.001 * a * a,
    peak12: a => 1 / (1 + ((a - 12) / 0.4) ** 2),
    peak5: a => 1 / (1 + ((a - 5) / 0.15) ** 2),
    ripple: a => 0.5 + 0.5 * Math.cos(a * 9),
};
const RESOLVED = [
    ['uniform12', 0, 'cosine'], ['uniform12', 30, 'cosine'], ['lambertian20', 0, 'smooth'],
    ['uniform12', 0, 'peak12'], ['uniform12', 0, 'peak5'], ['lambertian20', 10, 'peak12'],
    ['user20', 0, 'peak5'], ['uniform12', 30, 'ripple'], ['uniform60', 0, 'ripple'], ['grid9', 0, 'peak5'],
];
const maxDifference = (a, b) => Math.abs(a - b);
const resolved = RESOLVED.map(([cone, axis, quantity]) => {
    const spec = makeConeSpec(CONES[cone]);
    const q = QUANTITIES[quantity];
    const averageAt = list => list.reduce((sum, n) => sum + n.weight * q(n.aoiDeg), 0);
    const r = resolveConeNodes(spec, axis, averageAt, maxDifference);
    return {
        cone, spec: CONES[cone], axis_deg: axis, quantity, count: r.count, average: r.average,
        nodes: r.nodes.map(n => ({ aoi_deg: n.aoiDeg, weight: n.weight })),
    };
});
console.log(`  ${resolved.length} resolved averages, counts ${resolved.map(r => r.count).join(' ')}`);

// ── Spectra ────────────────────────────────────────────────────────────────

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, front, back, cone, extra = {}) => ({
    tfs_version: '1.0', id: `cone-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 },
    surfaceMode: back.length ? 'both_independent' : 'front_only', mfEvalMode: 'side',
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '',
    ...(cone ? { cone } : {}), ...extra,
});

// (HL)^7 LL (LH)^7, quarter-waves at 560 nm: a passband that a wide cone smears.
const qw = n => 560 / (4 * n);
const mirror = Array.from({ length: 7 }, () => [['TiO2', qw(2.4)], ['SiO2', qw(1.46)]]).flat();
const passband = [...mirror, ['SiO2', qw(1.46)], ['SiO2', qw(1.46)], ...[...mirror].reverse()];
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];

const corpusDir = join(JS_DIR, 'tests', 'fixtures', 'designs', 'cone-user-distribution');
const corpus = JSON.parse(readFileSync(join(corpusDir, readdirSync(corpusDir).find(f => f.endsWith('.tfs'))), 'utf8'));

const SPECTRA = [
    { name: 'corpus user distribution', design: corpus, mode: 'front', range: [400, 800, 50], thetas: [0, 30, 45] },
    { name: 'AR both sides, uniform', design: part('ar both', ar4, ar4.slice().reverse(), CONES.uniform12), mode: 'total', range: [400, 800, 40], thetas: [0, 20] },
    { name: 'back coating, Lambertian', design: part('back', [], ar4, CONES.lambertian20), mode: 'back', range: [450, 750, 50], thetas: [0, 40] },
    { name: 'numerical aperture', design: part('na', ar4, [], CONES.na), mode: 'front', range: [400, 800, 100], thetas: [0, 60] },
    { name: 'f-number', design: part('f', ar4, [], CONES.fNumber), mode: 'front', range: [400, 800, 100], thetas: [10] },
    { name: 'narrow passband, wide cone', design: part('passband', passband, [], { enabled: true, halfAngleDeg: 20 }),
        mode: 'front', range: [536, 584, 2], thetas: [0, 10] },
    { name: 'cone past grazing', design: part('grazing', [['SiO2', 99]], [], CONES.uniform60), mode: 'front', range: [400, 800, 100], thetas: [50, 80] },
    { name: 'user table, tilted', design: part('table', ar4, [], CONES.user20), mode: 'front', range: [400, 800, 100], thetas: [30] },
    { name: 'cone off', design: part('off', ar4, [], { enabled: false, halfAngleDeg: 12 }), mode: 'front', range: [400, 800, 100], thetas: [0, 30] },
];
const spectra = SPECTRA.map(({ name, design, mode, range: [from, to, step], thetas }) => {
    const params = { lambdaStart: from, lambdaEnd: to, lambdaStep: step, thetas };
    const data = computeOpticalSpectrum(design, params, mode);
    const keys = ['T', 'R', 'A', 'Ts', 'Rs', 'As', 'Tp', 'Rp', 'Ap'];
    return {
        name, design, eval_mode: mode, params, wavelengths_nm: nums(data.lambda),
        series: data.series.map(s => ({ theta: s.theta, ...Object.fromEntries(keys.map(k => [k, nums(s[k])])) })),
    };
});
console.log(`  ${spectra.length} spectra`);

const text = JSON.stringify({
    source: `Written by tools/reference/cone.mjs from TFStudio ${jsVersion}. Cone nodes (coneNodes), the node count rule ` +
        `(resolveConeNodes, tolerance ${CONE_AVERAGE_TOLERANCE}) and the Optical Evaluation spectra of designs lit by a cone. ` +
        `WASM kernel ${tmmWasmActive()}. Angles in degrees, wavelengths in nm, R, T and A as fractions.`,
    nodes, resolved, spectra,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
