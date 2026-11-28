// Records what the JavaScript TFStudio's colorimetry computes, into
// crates/tf-color/. The Rust tests read the files, so they run without the JavaScript
// app.
//
//   node tools/reference/color.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is
// only read.
//
// Files written:
//   data/tables.json         the CIE tables the crate embeds: the 1931 2 degree and 1964
//                            10 degree colour-matching functions and the D65 and D50
//                            relative spectral power distributions, 380 to 780 nm at 5 nm
//   data/solar.json          the ASTM G173-03 solar spectrum, 280 to 2500 nm at 5 nm
//   tests/data/color.json    colorReport (colorimetry/report.js) of spectra on several
//                            grids under every observer and illuminant, with the sRGB swatch
//                            at both exposures, and CIEDE2000 (colorimetry/deltaE.js) of
//                            published and generated pairs
//
// A value that is NaN in JavaScript is written as null.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const CRATE = join(REPO, 'crates', 'tf-color');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const load = file => import(pathToFileURL(join(JS_DIR, 'src', 'utils', 'physics', 'colorimetry', file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { cmfTable, illumValue } = await load('tables.js');
const { colorReport } = await load('report.js');
const { xyzToSRGB } = await load('srgb.js');
const { ciede2000, labDifference } = await load('deltaE.js');

const num = value => (Number.isFinite(value) ? value : null);
const source = `Written by tools/reference/color.mjs from TFStudio ${jsVersion} (utils/physics/colorimetry).`;

function write(path, value) {
    mkdirSync(dirname(path), { recursive: true });
    const text = JSON.stringify(value) + '\n';
    writeFileSync(path, text, 'utf8');
    console.log(`  ${relative(REPO, path)}  ${(text.length / 1024).toFixed(0)} KB`);
}

// ── The tables ───────────────────────────────────────────────────────────────

const NODES = Array.from({ length: 81 }, (_, i) => 380 + 5 * i);
write(join(CRATE, 'data', 'tables.json'), {
    source: `${source} CIE 15:2004 tables, 380 to 780 nm at 5 nm: rows of wavelength, x, y, z for the observers and wavelength, value for the illuminants.`,
    cmf2: cmfTable('2'),
    cmf10: cmfTable('10'),
    d65: NODES.map(lambda => [lambda, illumValue('D65', lambda)]),
    d50: NODES.map(lambda => [lambda, illumValue('D50', lambda)]),
});

// ── The solar spectrum ───────────────────────────────────────────────────────

const solar = await import(pathToFileURL(join(JS_DIR, 'src', 'utils', 'physics', 'solarSpectrum.js')).href);
write(join(CRATE, 'data', 'solar.json'), {
    source: `${source} The ASTM G173-03 reference solar spectrum (AM1.5 global tilt) as rows of wavelength in nm and irradiance in W/m^2/nm, the mean of each 5 nm bin, 280 to 2500 nm (utils/physics/solarSpectrum.js).`,
    am15g: solar.AM1_5G_5NM,
});

// ── Spectra ──────────────────────────────────────────────────────────────────

const grid = (from, to, step) => {
    const out = [];
    for (let lambda = from; lambda <= to + 1e-9; lambda += step) out.push(Math.round(lambda * 1e6) / 1e6);
    return out;
};
const smooth = lambda => 0.04 + 0.1 * (1 - Math.cos(((lambda - 380) / 400) * 4 * Math.PI)) / 2;
const SPECTRA = [
    ['white, 5 nm', grid(380, 780, 5), () => 1],
    ['half grey, 1 nm', grid(380, 780, 1), () => 0.5],
    ['step at 550 nm, 1 nm', grid(380, 780, 1), l => (l < 550 ? 0 : 1)],
    ['notch at 500 nm, 2 nm', grid(380, 780, 2), l => 1 - 0.9 * Math.exp(-(((l - 500) / 10) ** 2))],
    ['antireflection-like, 0.5 nm', grid(380, 780, 0.5), smooth],
    ['ramp, 5 nm', grid(380, 780, 5), l => 0.3 + (0.6 * (l - 380)) / 400],
    ['past both ends of the band, ragged, 3.7 nm', grid(350, 820, 3.7), l => smooth(l) * 3 + 0.01],
    ['coarse, 50 nm', grid(380, 780, 50), l => 0.1 + (0.8 * (l - 380)) / 400],
    ['purple, 2 nm', grid(380, 780, 2), l => (l < 440 || l > 640 ? 0.9 : 0.02)],
    ['saturated blue, 1 nm', grid(380, 780, 1), l => 0.01 + 0.8 * Math.exp(-(((l - 455) / 12) ** 2))],
    ['saturated red, 1 nm', grid(380, 780, 1), l => 0.005 + 0.9 / (1 + Math.exp(-(l - 610) / 6))],
    ['dim, 5 nm', grid(380, 780, 5), l => 0.001 * smooth(l)],
];

const OBSERVERS = ['2', '10'];
const ILLUMINANTS = ['D65', 'D50', 'A', 'E'];

const xyz = ({ X, Y, Z }) => [X, Y, Z];
const reports = [];
for (const [name, lambda, f] of SPECTRA) {
    const values = lambda.map(f);
    for (const observer of OBSERVERS) for (const illuminant of ILLUMINANTS) {
        const r = colorReport({ lambda, values }, { observer, illuminant });
        reports.push({
            name, observer, illuminant,
            lambda_nm: lambda,
            values,
            xyz: xyz(r.XYZ), white: xyz(r.white),
            xy: [r.xy.x, r.xy.y], white_xy: [r.whiteXy.x, r.whiteXy.y],
            lab: [r.Lab.L, r.Lab.a, r.Lab.b, r.Lab.C, r.Lab.h],
            luv: [r.Luv.L, r.Luv.u, r.Luv.v, r.Luv.C, r.Luv.h, r.Luv.s],
            hunter: [r.Hunter.L, r.Hunter.a, r.Hunter.b],
            uv_prime: [r.uvP.up, r.uvP.vp],
            uv_1960: [r.uv60.u, r.uv60.v],
            dominant_nm: num(r.dom.dom ?? NaN),
            complementary_nm: num(r.dom.comp ?? NaN),
            purity: r.dom.purity,
            cct_k: num(r.cct.cct), duv: num(r.cct.duv), locus_t_k: num(r.cct.locusT),
            rgb: r.rgb,
            rgb_fit: xyzToSRGB(r.XYZ, r.white, { fit: true }),
        });
    }
}
console.log(`  ${reports.length} colour reports`);

// ── CIEDE2000 ────────────────────────────────────────────────────────────────

// Pairs 1 to 8 of the test data of Sharma, Wu and Dalal, Color Res. Appl. 30, 21 (2005),
// Table 1, and the differences the paper gives for them; the others are generated.
const SHARMA = [
    [[50.0000, 2.6772, -79.7751], [50.0000, 0.0000, -82.7485], 2.0425],
    [[50.0000, 3.1571, -77.2803], [50.0000, 0.0000, -82.7485], 2.8615],
    [[50.0000, 2.8361, -74.0200], [50.0000, 0.0000, -82.7485], 3.4412],
    [[50.0000, -1.3802, -84.2814], [50.0000, 0.0000, -82.7485], 1.0000],
    [[50.0000, -1.1848, -84.8006], [50.0000, 0.0000, -82.7485], 1.0000],
    [[50.0000, -0.9009, -85.5211], [50.0000, 0.0000, -82.7485], 1.0000],
    [[50.0000, 0.0000, 0.0000], [50.0000, -1.0000, 2.0000], 2.3669],
    [[50.0000, -1.0000, 2.0000], [50.0000, 0.0000, 0.0000], 2.3669],
];
function mulberry32(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(20261120);
const lab = () => ({ L: rand() * 100, a: (rand() - 0.5) * 160, b: (rand() - 0.5) * 160 });
const generated = Array.from({ length: 300 }, () => {
    const a = lab();
    // Half of them close, half far, a few on the hue-angle seams.
    const b = rand() < 0.5 ? { L: a.L + (rand() - 0.5) * 4, a: a.a + (rand() - 0.5) * 4, b: a.b + (rand() - 0.5) * 4 } : lab();
    return [a, b];
});
const edgeCases = [
    [{ L: 50, a: 0, b: 0 }, { L: 50, a: 0, b: 0 }],
    [{ L: 0, a: 0, b: 0 }, { L: 100, a: 0, b: 0 }],
    [{ L: 50, a: 40, b: 1e-6 }, { L: 50, a: 40, b: -1e-6 }],
    [{ L: 50, a: -40, b: 1e-6 }, { L: 50, a: -40, b: -1e-6 }],
    [{ L: 50, a: 30, b: 30 }, { L: 50, a: -30, b: -30 }],
    [{ L: 20, a: 100, b: 0 }, { L: 80, a: -100, b: 0 }],
];
const toLab = ([L, a, b]) => ({ L, a, b });
const pairs = [
    ...SHARMA.map(([x, y, published]) => ({ source: 'Sharma, Wu and Dalal 2005', lab1: toLab(x), lab2: toLab(y), published })),
    ...generated.map(([x, y]) => ({ source: 'generated', lab1: x, lab2: y })),
    ...edgeCases.map(([x, y]) => ({ source: 'edge', lab1: x, lab2: y })),
].map(pair => ({
    ...pair,
    de00: ciede2000(pair.lab1, pair.lab2),
    difference: (({ dL, da, db, dEab, dE00 }) => ({ dL, da, db, dEab, dE00 }))(labDifference(pair.lab1, pair.lab2)),
}));
console.log(`  ${pairs.length} colour differences`);

write(join(CRATE, 'tests', 'data', 'color.json'), { source, reports, pairs });
