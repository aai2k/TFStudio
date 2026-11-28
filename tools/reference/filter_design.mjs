// Records what the JavaScript TFStudio's Filter Design wizard computes (utils/filter/), into
// crates/tf-filter/tests/data/filter_design.json, so the Rust tests of tf-filter run without the
// JavaScript app.
//
//   node tools/reference/filter_design.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each case holds the
// wizard's parameters as the window sends them and what the JavaScript computes from them, in the
// shape the Rust analyses answer in.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-filter', 'tests', 'data', 'filter_design.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const F = await load('src/utils/filter/filterDesign.js');
const { buildFilterDesignObject } = await load('src/utils/filter/filterDesignBuild.js');
const { getMaterialById } = await load('src/utils/materials/catalogManager.js');
if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const idx = id => F.materialIndexFn(id, getMaterialById);

// The parameters of the wizard as the window sends them: `aoi` the working angle and `heldAoi` the
// largest angle the passband is held over, both in the incident medium.
const MATS = { matH: 'builtin:Nb2O5', matL: 'builtin:SiO2', substrateMaterial: 'builtin:BK7', incidentMedium: 'builtin:Air' };
const spec = (extra = {}) => ({
    ...MATS, lambda0_nm: 600, passHalf_nm: 1.5, stopHalf_nm: 4.5, passLevel: 89.13, stopLevel: 0.1,
    aoi: 0, heldAoi: 0, pol: 'avg', ...extra,
});

const tag = (p, id) => (id === p.matH ? 'H' : 'L');
const embeddedAoi = (p, deg) => F.embeddedAngleDeg({ aoiDeg: deg, nInc: idx(p.incidentMedium), nSub: idx(p.substrateMaterial), lambda0_nm: p.lambda0_nm });
const searchTarget = p => F.buildFilterTarget({
    lambda0_nm: p.lambda0_nm, halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm, passLevel: p.passLevel,
    aoi: embeddedAoi(p, p.aoi), pol: p.pol, holdAoi: p.heldAoi > p.aoi ? embeddedAoi(p, p.heldAoi) : 0,
});
const layerOut = l => ({ tag: l.tag, d: l.d });
const embeddedLayerOut = l => ({ tag: l.tag, role: l.role, order: l.order, d: l.d });
const pointOut = pt => ({ lambda: pt.lambda, target: pt.target, band: pt.band, sigma: pt.sigma });

// setup
function jsSetup(p, cavities) {
    const l0 = p.lambda0_nm;
    const [nH, nL, nS] = [p.matH, p.matL, p.substrateMaterial].map(id => idx(id)(l0)[0]);
    const sf = p.passHalf_nm > 0 ? p.stopHalf_nm / p.passHalf_nm : 0;
    const rec = F.recommendCavities({ shapeFactor: sf, Tpass: p.passLevel / 100, Tstop: p.stopLevel / 100 });
    const N = cavities ?? rec.recommended;
    let family = [];
    try {
        family = F.buildPrototypeFamily({
            nH: idx(p.matH), nL: idx(p.matL), nSub: idx(p.substrateMaterial), lambda0_nm: l0, cavities: N,
            targetFWHM: 2 * p.passHalf_nm, passLevel: p.passLevel / 100,
        });
    } catch { family = []; }
    const lossless = !((idx(p.matH)(l0)[1] > 1e-5) || (idx(p.matL)(l0)[1] > 1e-5));
    const target = F.buildFilterTarget({ lambda0_nm: l0, halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm, passLevel: p.passLevel });
    return {
        lossless, withoutIndex: null, substrateIndex: nS,
        bounds: { mirror: F.MIRROR_BOUNDS, order: F.ORDER_BOUNDS }, couplingD: F.couplingOrder(nH, nL, nS), shapeFactor: sf,
        recommended: { q: rec.q, recommended: rec.recommended, threshold: rec.threshold }, cavities: N,
        family: family.map(r => ({ notationM: r.notationM, spacerOrder: r.spacerOrder })),
        targetPoints: target.points.map(pointOut),
    };
}

// structures
function jsPrototypeCandidate(p, N, m, k) {
    const l0 = p.lambda0_nm;
    const d = F.couplingOrder(...[p.matH, p.matL, p.substrateMaterial].map(id => idx(id)(l0)[0]));
    const mirrors = F.coupledMirrors(N, m, d);
    const spacers = new Array(N).fill(Math.max(1, Math.round(k)));
    return {
        mirrors, spacers, isSeed: true, layers: F.structureLayerCount(mirrors, spacers),
        thicknessNm: F.structureThickness(mirrors, spacers, F.qwThickness(idx(p.matH), l0), F.qwThickness(idx(p.matL), l0)),
    };
}

// curves, with the wavelength grid of SpectrumPlot.js
function plotGrid(p, windowNm, targetReach) {
    const width = windowNm || Math.max(p.stopHalf_nm * 1.5, p.passHalf_nm * 2.5, targetReach, 5);
    const low = p.lambda0_nm - width, high = p.lambda0_nm + width;
    const set = new Set();
    const coarse = Math.max((high - low) / 500, 0.02);
    for (let v = low; v <= high; v += coarse) set.add(Math.round(v * 1e4) / 1e4);
    const fineWidth = Math.max(p.passHalf_nm * 4, 1);
    const fineStep = Math.max(fineWidth / 300, 0.003);
    for (let v = p.lambda0_nm - fineWidth; v <= p.lambda0_nm + fineWidth; v += fineStep) set.add(Math.round(v * 1e4) / 1e4);
    return [...set].sort((a, b) => a - b);
}

function builtLayers(p, mirrors, spacers, arMode) {
    const design = buildFilterDesignObject({
        name: 'x', matH: p.matH, matL: p.matL, substrateMaterial: p.substrateMaterial,
        incidentMedium: p.incidentMedium, exitMedium: 'builtin:Air', lambda0_nm: p.lambda0_nm,
        candidate: { mirrors, spacers }, arMode, halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm, aoi: p.aoi, pol: p.pol,
    });
    return {
        layers: design.frontLayers.map(l => ({ tag: tag(p, l.material), d: l.thickness })),
        reference: design.referenceWavelength,
    };
}

function jsCurve(p, view, plot) {
    const targetReach = plot.withTarget
        ? F.buildFilterTarget({ lambda0_nm: p.lambda0_nm, halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm, passLevel: p.passLevel })
            .points.reduce((w, pt) => Math.max(w, Math.abs(pt.lambda - p.lambda0_nm)), 0)
        : 0;
    const x = plotGrid(p, plot.windowNm, targetReach);
    const nSub = idx(p.substrateMaterial), nH = idx(p.matH), nL = idx(p.matL);
    if (view.kind === 'ideal') {
        const t = F.idealFilterCurve({
            lambda0_nm: p.lambda0_nm, halfPass: p.passHalf_nm, halfStop: p.stopHalf_nm,
            passLevel: p.passLevel / 100, stopLevel: p.stopLevel / 100,
        });
        return { x, transmittance: x.map(v => t(v) * 100) };
    }
    let layers, embedded = true;
    if (view.kind === 'prototype') {
        const d = F.couplingOrder(...[p.matH, p.matL, p.substrateMaterial].map(id => idx(id)(p.lambda0_nm)[0]));
        layers = F.buildPrototypeLayers({
            nH, nL, lambda0_nm: p.lambda0_nm, mirrors: F.coupledMirrors(view.cavities, view.mirror, d),
            spacers: new Array(view.cavities).fill(view.spacer),
        });
    } else if (view.kind === 'selected') {
        const buildAt = reference_nm => F.buildPrototypeLayers({ nH, nL, lambda0_nm: reference_nm, mirrors: view.mirrors, spacers: view.spacers });
        layers = buildAt(F.designReference({ buildAt, target: F.buildFilterTarget(searchTarget(p)), nSub }));
    } else {
        const built = builtLayers(p, view.mirrors, view.spacers, view.arMode);
        layers = built.layers.map(l => ({ nk: l.tag === 'H' ? nH : nL, d: l.d, tag: l.tag }));
        embedded = false;
    }
    if (!layers.length) return { empty: true };
    const nInc = idx(p.incidentMedium);
    const transmittance = x.map(v => (embedded
        ? F.embeddedT(layers, v, nSub, embeddedAoi(p, plot.aoi), plot.pol)
        : F.spectrumT(layers, v, [nInc, nSub], plot.aoi, plot.pol)) * 100);
    return {
        x, transmittance, layers: layers.map(embedded ? embeddedLayerOut : layerOut), layerCount: layers.length,
        thicknessNm: layers.reduce((s, l) => s + l.d, 0),
    };
}

// the finished filter
function jsBuild(p, mirrors, spacers, arMode) {
    const { layers, reference } = builtLayers(p, mirrors, spacers, arMode);
    const nH = idx(p.matH), nL = idx(p.matL), nSub = idx(p.substrateMaterial), nInc = idx(p.incidentMedium);
    const filterLayers = F.buildPrototypeLayers({ nH, nL, lambda0_nm: reference, mirrors, spacers });
    const adj = F.adjustToIncidentMedium({
        filterLayers, nH, nL, nInc, nSub, lambda0_nm: p.lambda0_nm, mode: arMode, aoiDeg: p.aoi, pol: p.pol,
    });
    return { layers, arLayers: adj.arLayers.map(layerOut), referenceNm: reference, residualR: adj.residualR };
}

// the integer search
function jsSearch(p, s) {
    const l0 = p.lambda0_nm;
    const { candidates } = F.globalIntegerSearch({
        nH: idx(p.matH), nL: idx(p.matL), nSub: idx(p.substrateMaterial), lambda0_nm: l0, target: searchTarget(p),
        cavities: s.cavities, seedMirror: s.seedMirror, seedSpacer: s.seedSpacer, seedMirrors: s.seedMirrors,
        symMirrors: s.symMirrors, symCavities: s.symCavities, restarts: s.restarts, rngSeed: s.rngSeed,
    });
    return candidates.map(c => ({
        mirrors: c.mirrors, spacers: c.spacers, mf: c.mf, mf0: c.mf0, mfTilt: c.mfTilt,
        layers: c.layers, thicknessNm: c.thicknessNm, isSeed: !!c.isSeed,
    }));
}

// cases
const SETUPS = [
    ['600 nm, Nb2O5 and SiO2 on BK7', spec(), null],
    ['600 nm with three cavities fixed', spec(), 3],
    ['1550 nm, TiO2 and SiO2', spec({ matH: 'builtin:TiO2', lambda0_nm: 1550, passHalf_nm: 0.8, stopHalf_nm: 2.4 }), null],
    ['633 nm, Ta2O5 on silica, shallow shoulders', spec({ matH: 'builtin:Ta2O5', substrateMaterial: 'builtin:SiO2', lambda0_nm: 633, passHalf_nm: 0.5, stopHalf_nm: 2, passLevel: 80, stopLevel: 1 }), null],
    ['a passband no row can hold', spec({ passHalf_nm: 0.0005, stopHalf_nm: 0.002 }), null],
    ['a wide passband at 800 nm', spec({ lambda0_nm: 800, passHalf_nm: 12, stopHalf_nm: 30 }), null],
    ['a silicon layer absorbs', spec({ matH: 'builtin:Si', lambda0_nm: 1550, passHalf_nm: 1, stopHalf_nm: 3 }), null],
];
const PROTOTYPES = [
    [spec(), 4, 9, 1], [spec(), 4, 5, 3], [spec(), 3, 8.4, 2], [spec({ lambda0_nm: 1550, matH: 'builtin:TiO2' }), 5, 12, 4],
];
const STRUCTURES = [
    { mirrors: [9, 17, 17, 17, 9], spacers: [1, 1, 1, 1] },
    { mirrors: [8, 17, 17, 17, 8], spacers: [2, 2, 2, 2] },
    { mirrors: [6, 12, 12, 6], spacers: [3, 3, 3] },
    { mirrors: [5, 11, 13, 9], spacers: [2, 4, 1] },
];
const CURVES = [];
const addCurve = (name, p, view, plot) => CURVES.push([name, p, view, plot]);
addCurve('the specification as a bell', spec(), { kind: 'ideal' }, { aoi: 0, pol: 's' });
addCurve('a shallow specification as a bell', spec({ passLevel: 70, stopLevel: 2 }), { kind: 'ideal' }, { aoi: 0, pol: 's' });
addCurve('the prototype of step 4', spec(), { kind: 'prototype', cavities: 4, mirror: 9, spacer: 1 }, { aoi: 0, pol: 's', withTarget: true });
addCurve('a high-order prototype', spec({ lambda0_nm: 1550, matH: 'builtin:TiO2', passHalf_nm: 0.8, stopHalf_nm: 2.4 }), { kind: 'prototype', cavities: 5, mirror: 12, spacer: 4 }, { aoi: 0, pol: 's', withTarget: true });
for (const [i, s] of STRUCTURES.entries()) {
    addCurve(`a selected structure ${i + 1}`, spec(), { kind: 'selected', ...s }, { aoi: 0, pol: 's', withTarget: true });
}
const TILT = spec({ aoi: 45, heldAoi: 55, pol: 's' });
addCurve('a selected structure at 45 degrees, s', TILT, { kind: 'selected', ...STRUCTURES[0] }, { aoi: 45, pol: 's', withTarget: true });
const TILT_P = spec({ aoi: 30, heldAoi: 30, pol: 'p' });
addCurve('a selected structure at 30 degrees, p', TILT_P, { kind: 'selected', ...STRUCTURES[1] }, { aoi: 30, pol: 'p', withTarget: true });
for (const arMode of ['none', '1layer', 'vcoat']) {
    addCurve(`the finished filter, ${arMode}`, spec(), { kind: 'built', ...STRUCTURES[0], arMode }, { aoi: 0, pol: 's' });
}
const TILT_AVG = spec({ aoi: 45, heldAoi: 45, pol: 'avg' });
addCurve('the finished filter at 45 degrees, natural light', TILT_AVG, { kind: 'built', ...STRUCTURES[1], arMode: 'vcoat' }, { aoi: 45, pol: 'avg' });
const TILT_S = spec({ aoi: 45, heldAoi: 45, pol: 's' });
addCurve('the finished filter at 45 degrees, s, one layer', TILT_S, { kind: 'built', ...STRUCTURES[2], arMode: '1layer' }, { aoi: 45, pol: 's' });
const TILT_P2 = spec({ aoi: 30, heldAoi: 30, pol: 'p', incidentMedium: 'builtin:Air' });
addCurve('the finished filter at 30 degrees, p', TILT_P2, { kind: 'built', ...STRUCTURES[3], arMode: 'vcoat' }, { aoi: 30, pol: 'p' });

const BUILDS = [
    ['no coat', spec(), STRUCTURES[0], 'none'],
    ['one layer', spec(), STRUCTURES[1], '1layer'],
    ['a V coat', spec(), STRUCTURES[1], 'vcoat'],
    ['a V coat on an L-ended filter', spec(), STRUCTURES[2], 'vcoat'],
    ['a V coat at 45 degrees, natural light', TILT_AVG, STRUCTURES[0], 'vcoat'],
    ['a V coat at 45 degrees, s', TILT_S, STRUCTURES[3], 'vcoat'],
    ['one layer at 30 degrees, p', TILT_P2, STRUCTURES[1], '1layer'],
    ['a V coat at 1550 nm', spec({ lambda0_nm: 1550, matH: 'builtin:TiO2', passHalf_nm: 0.8, stopHalf_nm: 2.4, aoi: 20, heldAoi: 20, pol: 'avg' }), STRUCTURES[1], 'vcoat'],
];
const SEARCHES = [
    ['normal incidence', spec(), { cavities: 4, seedMirror: 9, seedSpacer: 1, seedMirrors: [9, 17, 17, 17, 9], symMirrors: false, symCavities: false, restarts: 14, rngSeed: 777 }],
    ['symmetric structure', spec(), { cavities: 4, seedMirror: 8, seedSpacer: 2, seedMirrors: [8, 17, 17, 17, 8], symMirrors: true, symCavities: true, restarts: 10, rngSeed: -123456 }],
    ['at 45 degrees held to 55', TILT, { cavities: 3, seedMirror: 9, seedSpacer: 1, seedMirrors: [9, 17, 17, 9], symMirrors: false, symCavities: false, restarts: 8, rngSeed: 31 }],
];

const out = { source: `TFStudio JavaScript ${jsVersion}`, setups: [], prototypes: [], curves: [], builds: [], searches: [] };
for (const [name, p, cavities] of SETUPS) out.setups.push({ name, p, cavities, expected: jsSetup(p, cavities) });
for (const [p, N, m, k] of PROTOTYPES) out.prototypes.push({ name: `${N} cavities, m ${m}, k ${k}`, p, cavities: N, mirror: m, spacer: k, expected: jsPrototypeCandidate(p, N, m, k) });
for (const [name, p, view, plot] of CURVES) out.curves.push({ name, p, view, plot, expected: jsCurve(p, view, plot) });
for (const [name, p, s, arMode] of BUILDS) out.builds.push({ name, p, mirrors: s.mirrors, spacers: s.spacers, arMode, expected: jsBuild(p, s.mirrors, s.spacers, arMode) });
for (const [name, p, s] of SEARCHES) {
    const started = Date.now();
    out.searches.push({ name, p, search: s, expected: jsSearch(p, s) });
    console.log(`search ${name}: ${((Date.now() - started) / 1000).toFixed(1)} s, ${out.searches.at(-1).expected.length} candidates`);
}

const plain = value => JSON.parse(JSON.stringify(value, (key, item) => (item === undefined || (typeof item === 'number' && !Number.isFinite(item)) ? null : item)));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(plain(out))}\n`);
console.log(`written to ${relative(REPO, OUT)}`);

