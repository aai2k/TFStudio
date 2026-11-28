// Records what the JavaScript TFStudio computes for materials, into
// crates/tf-materials/. The Rust tests read these files, so they run without the
// JavaScript app.
//
//   node tools/reference/materials.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. The
// refractiveindex.info database is read from its refractiveindex-db submodule, or
// from the folder in RII_DB_DIR (the one that holds `database/data`), or from
// ../reference/refractiveindex-db. Everything is only read.
//
// Files written:
//   data/builtin.json                 the built-in library as catalog records, the
//                                     file the crate loads with include_str!
//   tests/data/builtin_nk.json        n and k of every built-in material on a grid
//   tests/data/formulas.json          n of every formula number, per coefficient set
//   tests/data/interpolation.json     PCHIP, linear and n,k tables on a grid
//   tests/data/records.json           catalog records (formula with a k table,
//                                     tables, database pages) and their n, k, range
//   tests/data/range.json             ranges and coverage over the built-in library
//
// A value that is NaN in JavaScript is written as null.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const CRATE = join(REPO, 'crates', 'tf-materials');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const RII_DIR = [
    process.env.RII_DB_DIR,
    join(JS_DIR, 'refractiveindex-db'),
    resolve(REPO, '..', 'reference', 'refractiveindex-db'),
].filter(Boolean).find(dir => existsSync(join(dir, 'database', 'data')));
if (!RII_DIR) throw new Error('refractiveindex-db not found: set RII_DB_DIR');

const MATERIALS_DIR = join(JS_DIR, 'src', 'utils', 'materials');
const load = file => import(pathToFileURL(join(MATERIALS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { evalN } = await load('dispersionFormulas.js');
const { createInterpolator, createKInterpolator, createTabulatedNKSampler } = await load('pchip.js');
const { MATERIALS } = await load('materialDatabase.js');
const { buildBuiltinCatalog } = await load('catalogManager/builtinCatalog.js');
const { makeGetNK } = await load('catalogManager/dispersion.js');
const {
    materialRangeNm, materialsRangeCoverage, clampToCovered, clampLambdaToCovered, uncoveredMaterialRegions,
} = await load('materialRange.js');
const { parseMaterialDoc, riiToMaterialEntry } = await load('riiDatabase.js');
const { default: yaml } = await import(pathToFileURL(join(JS_DIR, 'node_modules', 'js-yaml', 'dist', 'js-yaml.mjs')).href);

const provenance = `Written by tools/reference/materials.mjs from TFStudio ${jsVersion} (src/utils/materials).`;

// A JSON number, or null where JavaScript has NaN or an infinity.
const num = value => (Number.isFinite(value) ? value : null);
const nums = values => values.map(num);

function write(path, value, { oneLinePer } = {}) {
    mkdirSync(dirname(path), { recursive: true });
    let text;
    if (oneLinePer) {
        const rest = Object.fromEntries(Object.entries(value).filter(([key]) => key !== oneLinePer));
        const head = JSON.stringify(rest).slice(0, -1);
        text = `${head},"${oneLinePer}":[\n${value[oneLinePer].map(item => JSON.stringify(item)).join(',\n')}\n]}\n`;
    } else {
        text = JSON.stringify(value) + '\n';
    }
    writeFileSync(path, text, 'utf8');
    console.log(`  ${relative(REPO, path)}  ${(text.length / 1024).toFixed(0)} KB`);
}

// Evenly spaced on a log axis, both ends included.
const logGrid = (from, to, count) =>
    Array.from({ length: count }, (_, i) => from * Math.pow(to / from, i / (count - 1)));

// The same generator for every file, so a rerun gives the same files.
function mulberry32(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ── The built-in library as catalog records ────────────────────────────────

// The catalog's own record of each built-in material with its getNK function
// replaced by what the function is made of, in the form a user catalog stores:
// Air as a one-term Cauchy series, a table as its rows, a formula with its
// coefficients and, for BK7, its k table in µm.
function builtinRecord(material, catalogRecord) {
    // eslint-disable-next-line no-unused-vars
    const { getNK, ...record } = catalogRecord;
    const f = material.getNK;
    if (f.constantNK) {
        if (f.constantNK[1] !== 0) throw new Error(`${material.id}: constant with k`);
        return { ...record, formulaNum: 102, coefficients: [f.constantNK[0]] };
    }
    if (f.tabData) {
        return { ...record, formulaNum: -1, interp: f.interp, coefficients: [], tabData: f.tabData };
    }
    if (f.dispersionFormula) {
        const { formulaNum, coefficients } = f.dispersionFormula;
        const kTable = f.kTable ? f.kTable.map(([lamNm, k]) => ({ lam_um: lamNm / 1000, k })) : [];
        return { ...record, formulaNum, coefficients, kTable, ...(kTable.length ? { interp: f.interp } : {}) };
    }
    throw new Error(`${material.id}: not a constant, a table or a formula`);
}

const catalog = buildBuiltinCatalog().materials;
const records = MATERIALS.map(material => builtinRecord(material, catalog[material.id]));

// Each record must give back what the JavaScript library computes from its
// function, or the file would not be the library.
{
    let worst = 0;
    for (const [i, material] of MATERIALS.entries()) {
        const fromRecord = makeGetNK(records[i]);
        for (const lam of [...logGrid(100, 50000, 200), ...(material.getNK.rangeNm ?? [])]) {
            const [n0, k0] = material.getNK(lam);
            const [n1, k1] = fromRecord(lam);
            if (!Object.is(n0, n1) && !(Number.isNaN(n0) && Number.isNaN(n1))) {
                worst = Math.max(worst, Math.abs(n0 - n1) / Math.abs(n0));
            }
            worst = Math.max(worst, Math.abs(k0 - k1) / Math.max(Math.abs(k0), 1e-300));
        }
    }
    // BK7's k table is in nm in its function and in µm in the record, so PCHIP
    // runs on a rescaled axis there: equal to rounding.
    if (!(worst < 1e-13)) throw new Error(`a built-in record differs from its function by ${worst}`);
    console.log(`built-in records against their functions: worst ${worst.toExponential(1)}`);
}

console.log('writing');
write(join(CRATE, 'data', 'builtin.json'), {
    source: `${provenance} Air is a one-term Cauchy series. A table material is its rows. BK7's k table is its ` +
        'internal-transmittance table converted to k, wavelengths in um.',
    materials: records,
}, { oneLinePer: 'materials' });

// ── n and k of the library on a grid ───────────────────────────────────────

const GRID_FROM_NM = 100;
const GRID_TO_NM = 50000;

function libraryGrid(material) {
    const f = material.getNK;
    const wavelengths = new Set(logGrid(GRID_FROM_NM, GRID_TO_NM, 160));
    const knots = f.tabData ? f.tabData.map(row => row[0]) : (f.kTable ?? []).map(row => row[0]);
    for (const [i, knot] of knots.entries()) {
        wavelengths.add(knot);
        if (i > 0) {
            const gap = knot - knots[i - 1];
            wavelengths.add(knots[i - 1] + gap / 2);
            wavelengths.add(knots[i - 1] + gap / 4);
        }
    }
    for (const edge of f.rangeNm ?? []) wavelengths.add(edge);
    return [...wavelengths].sort((a, b) => a - b);
}

write(join(CRATE, 'tests', 'data', 'builtin_nk.json'), {
    source: `${provenance} n and k from each built-in material's getNK, wavelengths in nm.`,
    materials: MATERIALS.map(material => {
        const wavelengths = libraryGrid(material);
        const nk = wavelengths.map(lam => material.getNK(lam));
        return {
            id: material.id,
            name: material.name,
            group: material.group,
            color: material.color,
            wavelengths_nm: wavelengths,
            n: nums(nk.map(pair => pair[0])),
            k: nums(nk.map(pair => pair[1])),
        };
    }),
}, { oneLinePer: 'materials' });

// ── Every formula number ───────────────────────────────────────────────────

// Coefficient sets for the formulas that have no database page to take them
// from. The sets named for a glass are that glass's published ones; the others
// are arbitrary numbers of the right size, chosen to give a real index over
// most of the grid, and `pole` marks a set built to hit a pole or a negative n².
const SELLMEIER_BK7 = [1.03961212, 0.00600069867, 0.231792344, 0.0200179144, 1.01046945, 103.560653];
const NAMED_SETS = {
    1: [
        { label: 'arbitrary Schott', coefficients: [2.4, -0.0088, 0.0237, 0.0007, -0.00005, 0.000006] },
        { label: 'pole: negative n2', pole: true, coefficients: [-0.5, 0.01, 0.02, 0, 0, 0] },
    ],
    2: [
        { label: 'N-BK7 Sellmeier 1 (SCHOTT)', coefficients: SELLMEIER_BK7 },
        { label: 'third pair zero', coefficients: [0.6961663, 0.0046791, 0.4079426, 0.0135120, 0, 0] },
        { label: 'pole: resonance inside the grid', pole: true, coefficients: [1.2, 1.0, 0.3, 0.5, 0, 0] },
    ],
    3: [
        { label: 'arbitrary Herzberger', coefficients: [1.4, 0.004, -0.0001, -0.002, 0.00002, -0.000001] },
        { label: 'pole: n below zero near lambda^2 = 0.028', pole: true, coefficients: [1.5, -0.5, 0, 0, 0, 0] },
    ],
    4: [
        { label: 'arbitrary Sellmeier 2', coefficients: [0.5, 1.2, 0.08, 0.9, 12] },
        { label: 'pole: resonance inside the grid', pole: true, coefficients: [0.5, 1.2, 1.0, 0.9, 2] },
    ],
    5: [
        { label: 'arbitrary Conrady', coefficients: [1.5, 0.004, 0.0003] },
        { label: 'pole: n below zero', pole: true, coefficients: [0.3, -0.5, 0.0003] },
    ],
    6: [
        { label: 'arbitrary Sellmeier 3', coefficients: [1.0, 0.006, 0.4, 0.02, 0.9, 0.05, 1.1, 100] },
        { label: 'fourth pair zero', coefficients: [1.0, 0.006, 0.4, 0.02, 0.9, 0.05, 0, 0] },
    ],
    7: [
        { label: 'arbitrary Handbook 1', coefficients: [2.4, 0.02, 0.03, 0.002] },
        { label: 'pole: negative n2', pole: true, coefficients: [0.5, -0.02, 0.5, 0.2] },
    ],
    8: [
        { label: 'arbitrary Handbook 2', coefficients: [2.2, 0.8, 0.05, 0.003] },
        { label: 'pole: resonance inside the grid', pole: true, coefficients: [2.2, 0.8, 1.0, 0.003] },
    ],
    9: [
        { label: 'arbitrary Sellmeier 4', coefficients: [2.3, 1.1, 0.04, 0.5, 120] },
        { label: 'pole: resonance inside the grid', pole: true, coefficients: [2.3, 1.1, 1.0, 0.5, 4] },
    ],
    10: [
        { label: 'arbitrary Extended', coefficients: [2.3, -0.01, 0.02, 0.0005, -0.00002, 0.000003, -0.0000001, 0.00000002] },
    ],
    11: [
        { label: 'N-BK7 as Sellmeier 5, pairs 4 and 5 zero', coefficients: [...SELLMEIER_BK7, 0, 0, 0, 0] },
        { label: 'arbitrary Sellmeier 5', coefficients: [0.7, 0.005, 0.4, 0.02, 0.9, 0.05, 0.3, 1.5, 0.8, 90] },
    ],
    12: [
        { label: 'arbitrary Extended 2', coefficients: [2.3, -0.01, 0.02, 0.0005, -0.00002, 0.000003, -0.0003, 0.00001] },
    ],
    13: [
        { label: 'arbitrary Extended 3', coefficients: [2.3, -0.01, -0.0002, 0.02, 0.0005, -0.00002, 0.000003, -0.0000001, 0.00000002] },
    ],
    101: [
        { label: 'N-BK7 as a general Sellmeier', coefficients: [1, 1.03961212, 0.00600069867, 0.231792344, 0.0200179144, 1.01046945, 103.560653] },
        { label: 'constant only', coefficients: [2.25] },
        { label: 'a pair is incomplete, the last number is ignored', coefficients: [1, 0.7, 0.005, 0.4] },
        { label: 'four pairs', coefficients: [1, 0.7, 0.005, 0.4, 0.02, 0.9, 0.05, 0.3, 80] },
        { label: 'pole: resonance inside the grid', pole: true, coefficients: [1, 1.2, 1.0, 0.5, 4] },
    ],
    102: [
        { label: 'three terms', coefficients: [1.45, 0.0035, 0.00002] },
        { label: 'one term', coefficients: [1.5] },
        { label: 'five terms', coefficients: [1.4, 0.01, 0.0001, 0.00001, 0.000001] },
        { label: 'no terms', pole: true, coefficients: [] },
        { label: 'pole: n below zero', pole: true, coefficients: [-1.2, 0.001] },
    ],
    103: [
        { label: 'arbitrary OptiLayer Schott', coefficients: [2.3, -0.01, 0.02, 0.0005, -0.00002, 0.000003, -0.0003] },
    ],
    104: [
        { label: 'arbitrary Hartmann', coefficients: [1.5, 0.05, 0.1] },
        { label: 'pole at 0.2 um', pole: true, coefficients: [1.5, 0.05, 0.2] },
    ],
    105: [
        { label: 'arbitrary Hartmann-2', coefficients: [1.5, 0.05, 0.1] },
        { label: 'pole at 0.2 um', pole: true, coefficients: [1.5, 0.05, 0.2] },
    ],
    106: [
        { label: 'arbitrary Drude', coefficients: [4.2, 0.1] },
        { label: 'pole: negative n2', pole: true, coefficients: [1.2, 0.1] },
    ],
    // Database formulas 6, 8 and 9 and the single-page formulas have pages of their own below;
    // these sets give the fixed forms a case that does not depend on the database.
    204: [
        { label: 'two resonances and a polynomial tail', coefficients: [1.0, 0.6, 2, 0.08, 1, 0.4, 2, 0.12, 1, 0.01, 1, 0.001, 2] },
        { label: 'only the first resonance', coefficients: [1.2, 0.8, 2, 0.05, 1] },
        { label: 'second resonance pole', pole: true, coefficients: [1.0, 0.6, 2, 0.08, 1, 0.4, 2, 1.0, 1] },
    ],
    207: [
        { label: 'arbitrary Herzberger', coefficients: [1.4, 0.004, -0.0001, -0.002, 0.00002, -0.000001] },
    ],
    208: [
        { label: 'arbitrary Retro', coefficients: [0.2, 0.15, 0.03, 0.001] },
        { label: 'pole: R reaches 1', pole: true, coefficients: [0.9, 0.5, 0.03, 0.02] },
    ],
    209: [
        { label: 'arbitrary Exotic', coefficients: [2.2, 0.01, 0.02, 0.05, 0.6, 0.04] },
        { label: 'pole at lambda^2 = C3', pole: true, coefficients: [2.2, 0.01, 1.0, 0.05, 0.6, 0.04] },
    ],
};

const FORMULA_NUMBERS = [
    ...Array.from({ length: 13 }, (_, i) => i + 1),
    101, 102, 103, 104, 105, 106,
    ...Array.from({ length: 9 }, (_, i) => 201 + i),
];

// The pages of the database, read once: those that are a formula, those that
// are a formula with a k table, and those that are a table.
function databasePages() {
    const dataDir = join(RII_DIR, 'database', 'data');
    const pages = [];
    for (const rel of readdirSync(dataDir, { recursive: true }).sort()) {
        if (!rel.endsWith('.yml')) continue;
        const text = readFileSync(join(dataDir, rel), 'utf8');
        if (!/type:\s*(formula \d|tabulated)/.test(text)) continue;
        try {
            const mat = parseMaterialDoc(yaml.load(text), rel.replace(/\\/g, '/'));
            const parts = rel.replace(/\\/g, '/').split('/');
            pages.push({ mat, book: parts[1] ?? '', page: (parts[parts.length - 1] ?? '').replace(/\.yml$/, '') });
        } catch { /* a page the parser does not read is not a case */ }
    }
    return pages;
}

// `count` entries of `list`, evenly spread, in order.
function spread(list, count) {
    if (list.length <= count) return list;
    return Array.from({ length: count }, (_, i) => list[Math.floor(i * list.length / count)]);
}

const pages = databasePages();
const formulaPages = pages.filter(({ mat }) => !mat.tableNK && mat.riiFormulaNum && mat.formulaCoeffs && mat.wavelengthRange);
const formulaPagesWithK = formulaPages.filter(({ mat }) => mat.tableK?.some(([, k]) => k !== 0));
const tablePages = pages.filter(({ mat }) => mat.tableNK && mat.tableNK.length > 1);

// A wavelength grid in µm around a range and past it, with the range's ends.
function pageGrid(lowNm, highNm) {
    const grid = logGrid(Math.max(lowNm / 2, 1), highNm * 2, 60).map(nm => nm / 1000);
    return [...grid, lowNm / 1000, highNm / 1000].sort((a, b) => a - b);
}

const SET_GRID_UM = [...logGrid(0.2, 6, 70), 0.1, 0.2, 0.5, 1, 2];

const formulaCases = [];
for (const number of FORMULA_NUMBERS) {
    const cases = [];
    for (const set of NAMED_SETS[number] ?? []) {
        const lambda = [...new Set([...SET_GRID_UM, 0.3, 1.0])].sort((a, b) => a - b);
        cases.push({
            label: set.label,
            coefficients: set.coefficients,
            lambda_um: lambda,
            n: nums(lambda.map(l => evalN(number, set.coefficients, l))),
        });
    }
    if (number >= 201 && number <= 209) {
        for (const { mat } of spread(formulaPages.filter(({ mat }) => mat.riiFormulaNum === number - 200), 4)) {
            const lambda = pageGrid(...mat.wavelengthRange);
            cases.push({
                label: `database page ${mat.dataPath}`,
                coefficients: mat.formulaCoeffs,
                lambda_um: lambda,
                n: nums(lambda.map(l => evalN(number, mat.formulaCoeffs, l))),
            });
        }
    }
    if (!cases.length) throw new Error(`formula ${number} has no case`);
    formulaCases.push({ formula: number, cases });
}

// A formula number with no evaluator.
const UNSUPPORTED = [0, 14, 100, 107, 200, 210, -1];
for (const number of UNSUPPORTED) {
    if (!Number.isNaN(evalN(number, [1, 2, 3], 0.5))) throw new Error(`formula ${number} has an evaluator`);
}

write(join(CRATE, 'tests', 'data', 'formulas.json'), {
    source: `${provenance} n from dispersionFormulas.js evalN; wavelengths in um.`,
    unsupported: UNSUPPORTED,
    formulas: formulaCases,
}, { oneLinePer: 'formulas' });

// ── Interpolation ──────────────────────────────────────────────────────────

const rand = mulberry32(20261120);

// Spectral-looking data: uneven spacing, a smooth trend and noise, so slopes
// change sign and the limiter on them is exercised.
function noisy(count, withPlateau) {
    let x = 300;
    const points = [];
    for (let i = 0; i < count; i++) {
        x += 5 + rand() * 60;
        let y = 1.5 + 0.4 * Math.sin(i / 4) + 0.1 * (rand() - 0.5);
        if (withPlateau && i >= 8 && i < 12) y = 1.9;
        points.push([x, y]);
    }
    return points;
}

// Points to evaluate at: below the table, at each knot, between knots, above.
function probes(points) {
    const xs = points.map(p => p[0]).filter(Number.isFinite).sort((a, b) => a - b);
    const lo = xs[0], hi = xs[xs.length - 1];
    const span = hi - lo || 1;
    const set = new Set([lo - span, lo - 1e-9, hi + 1e-9, hi + span]);
    for (const [i, x] of xs.entries()) {
        set.add(x);
        if (i > 0) {
            const gap = x - xs[i - 1];
            for (const f of [0.1, 0.25, 0.5, 0.75, 0.9]) set.add(xs[i - 1] + f * gap);
        }
    }
    return [...set].sort((a, b) => a - b);
}

const POINT_SETS = [
    ['SciPy oracle from material_pchip.mjs', [[0, 1], [0.7, 2.4], [1.9, 2.1], [3, 4], [5.5, 3.7]]],
    ['two points', [[400, 1.5], [600, 1.7]]],
    ['one point', [[500, 1.6]]],
    ['three points, monotone', [[400, 1.5], [500, 1.55], [900, 2.0]]],
    ['three points, peak', [[400, 1.5], [500, 2.0], [900, 1.4]]],
    ['repeated wavelength keeps the last row', [[400, 1.4], [500, 1.5], [500, 1.6], [600, 1.7]]],
    ['unsorted', [[900, 1.7], [400, 1.4], [600, 1.5], [500, 1.45], [700, 1.62]]],
    ['flat run then a rise', [[0, 1], [1, 1], [2, 1], [3, 2], [4, 3], [5, 3]]],
    ['steep step', [[400, 1.4], [500, 1.41], [510, 2.4], [520, 2.41], [800, 2.42]]],
    ['negative values', [[400, -1], [500, 0.5], [600, -0.2], [700, 0.1], [800, -0.4]]],
    ['non-finite points are left out', [[400, 1.4], [null, 1.5], [500, null], [600, 1.6], [700, 1.7], [800, 1.65]]],
    ['noisy, 30 points', noisy(30, false)],
    ['noisy with a plateau, 40 points', noisy(40, true)],
    ['noisy, 120 points', noisy(120, false)],
];

const interpolationCases = [];
for (const [label, points] of POINT_SETS) {
    // JSON null is how a missing number travels; the interpolator gets NaN.
    const given = points.map(([x, y]) => [x ?? NaN, y ?? NaN]);
    const xs = probes(given);
    for (const rule of ['pchip', 'linear']) {
        const at = createInterpolator(given, rule);
        interpolationCases.push({
            label, rule, extinction: false, points, x: xs, y: nums(xs.map(x => at(x))),
            knots: at.knots,
        });
    }
}

// An extinction table: a point below zero reads as zero.
const kPoints = [[400, 0.002], [450, -0.001], [500, 0.0004], [600, -0.3], [700, 0.05], [800, 0.01]];
for (const rule of ['pchip', 'linear']) {
    const at = createKInterpolator(kPoints, rule);
    const xs = probes(kPoints);
    interpolationCases.push({
        label: 'extinction table with negative points', rule, extinction: true,
        points: kPoints, x: xs, y: nums(xs.map(x => at(x))), knots: at.knots,
    });
}

// An n,k table as the sampler reads it: a k with no number is 0, a row with no
// n or no wavelength is left out, a negative k is read as 0.
const SAMPLER_ROWS = [
    ['plain', [[400, 1.5, 0], [500, 1.8, 0.04], [650, 1.65, 0.01], [800, 1.7, 0.02]]],
    ['missing k, negative k, bad rows', [[400, 1.5, null], [450, 1.6, -0.02], [500, null, 0.1], [null, 1.7, 0.1], [600, 1.75, 0.03], [700, 1.7]]],
    ['unsorted with a repeat', [[800, 1.7, 0.02], [400, 1.5, 0], [500, 1.8, 0.04], [500, 1.9, 0.05], [650, 1.65, 0.01]]],
    ['one row', [[550, 2.1, 0.3]]],
];
const samplerCases = [];
for (const [label, rows] of SAMPLER_ROWS) {
    for (const rule of ['pchip', 'linear']) {
        const given = rows.map(row => row.map(cell => cell ?? NaN));
        const getNK = createTabulatedNKSampler(given, rule);
        const xs = probes(rows.map(row => [row[0] ?? NaN, 0]));
        samplerCases.push({
            label, rule, rows,
            x: xs,
            nk: xs.map(x => getNK(x)).map(([n, k]) => [num(n), num(k)]),
            range_nm: getNK.rangeNm,
        });
    }
}

write(join(CRATE, 'tests', 'data', 'interpolation.json'), {
    source: `${provenance} Values of pchip.js createInterpolator, createKInterpolator and createTabulatedNKSampler.`,
    interpolators: interpolationCases,
    samplers: samplerCases,
}, { oneLinePer: 'interpolators' });

// ── Catalog records ────────────────────────────────────────────────────────

// A record as a user catalog or a design stores it, with what the JavaScript
// computes from it: n and k on a grid, and the range materialRangeNm reports.
function recordCase(label, record) {
    const getNK = makeGetNK(record);
    if (!getNK) return { label, record, resolves: false };
    const lo = record.lambdaMin != null ? record.lambdaMin * 1000 : 300;
    const hi = record.lambdaMax != null ? record.lambdaMax * 1000 : 3000;
    const knots = [
        ...(record.tabData ?? []).map(row => row[0]),
        ...(record.kTable ?? []).map(row => row.lam_um * 1000),
        // The ends of an active fit, where the material changes model.
        ...(record.dispersionFit?.active ? record.dispersionFit.rangeNm : []),
    ].filter(Number.isFinite);
    const wavelengths = [...new Set([
        ...logGrid(Math.max(Math.min(lo, ...knots, 400) / 2, 1), Math.max(hi, ...knots, 800) * 2, 120),
        ...knots, ...knots.map(k => k + 0.37),
        lo, hi,
    ])].sort((a, b) => a - b);
    const nk = wavelengths.map(lam => getNK(lam));
    const range = materialRangeNm({ ...record, getNK });
    return {
        label, record, resolves: true,
        wavelengths_nm: wavelengths,
        n: nums(nk.map(pair => pair[0])),
        k: nums(nk.map(pair => pair[1])),
        range_nm: range,
        held_flat: materialsRangeCoverage([{ id: 'x', material: { ...record, getNK } }], [1, 1e6]).offenders[0]?.heldFlat ?? null,
    };
}

// Materials read through an active dispersion fit inside its range (dispersionFits.js
// evaluateDispersionFit and its jets). The numbers of the models are arbitrary: what is
// compared is the arithmetic, not the physics of a material.
function fitCases() {
    const table = [[400, 1.95, 0.0012], [480, 1.9, 0.001], [560, 1.87, 0.0009], [700, 1.84, 0.0007],
        [900, 1.82, 0.0006], [1300, 1.8, 0.0005], [1800, 1.79, 0.0005]];
    const urbach = { kind: 'urbach', coefficients: [0.00002, -1.4, 1.3] };
    const zero = { kind: 'zero' };
    const fitted = (label, fit, extra = {}) => recordCase(label, {
        id: 'fit', name: 'Fitted', formulaNum: -1, interp: 'pchip', coefficients: [], kTable: [], tabData: table,
        dispersionFit: { active: true, rangeNm: [450, 1500], n: zero, k: zero, ...fit }, ...extra,
    });
    const metal = {
        epsilonInfinity: 1.2, plasmaEnergyEv: 9, drudeDampingEv: 0.05,
        oscillators: [
            { strengthEv2: 4, resonanceEv: 2.6, dampingEv: 0.5 },
            { strengthEv2: 2, resonanceEv: 4.1, dampingEv: 0.9 },
            { strengthEv2: 1.1, resonanceEv: 0.9, dampingEv: 0.3 },
        ],
    };
    const cauchy = coefficients => ({ kind: 'cauchy', coefficients });
    return [
        fitted('fit: cauchy n, urbach k', { n: cauchy([1.78, 0.012, -0.0004]), k: urbach }),
        fitted('fit: inactive', { active: false, n: cauchy([1.78, 0.012]), k: urbach }),
        fitted('fit: six cauchy terms, k zero, range at the table ends', {
            rangeNm: [400, 1800], n: cauchy([1.8, 0.01, -0.003, 0.0011, -0.00017, 0.00001]),
        }),
        fitted('fit: range past the table', { rangeNm: [300, 2500], n: cauchy([1.79, 0.011]), k: urbach }),
        fitted('fit: one-term Sellmeier n, cauchy k', {
            rangeNm: [500, 1200], n: { kind: 'sellmeier', coefficients: [1.6, 1.3, 0.021], terms: 1 },
            k: cauchy([0.0008, 0.00002]),
        }),
        fitted('fit: two-term Sellmeier n', {
            rangeNm: [450, 1600], n: { kind: 'sellmeier', coefficients: [1.2, 0.9, 0.018, 0.5, 12], terms: 2 }, k: urbach,
        }),
        fitted('fit: three-term Sellmeier n', {
            n: { kind: 'sellmeier', coefficients: [1, 0.8, 0.02, 0.4, 0.09, 0.2, 18], terms: 3 }, k: urbach,
        }),
        fitted('fit: Sellmeier pole inside the range', {
            rangeNm: [500, 900], n: { kind: 'sellmeier', coefficients: [1, 0.9, 0.36], terms: 1 },
        }),
        fitted('fit: component of a kind nobody knows', { n: { kind: 'bogus', coefficients: [1] }, k: urbach }),
        fitted('fit: reversed range is never read', { rangeNm: [900, 500], n: cauchy([1.78, 0.012]), k: urbach }),
        fitted('fit: complex model of a metal', { n: undefined, k: undefined, complex: metal }, {
            tabData: [[400, 1.2, 2.5], [600, 0.3, 3.5], [800, 0.2, 5], [1100, 0.3, 7], [1600, 0.5, 10]],
        }),
        fitted('fit: complex model, linear table', { n: undefined, k: undefined, complex: metal, rangeNm: [420, 1400] }, {
            interp: 'linear', tabData: [[400, 1.2, 2.5], [600, 0.3, 3.5], [800, 0.2, 5], [1100, 0.3, 7], [1600, 0.5, 10]],
        }),
        fitted('fit: linear table', { n: cauchy([1.78, 0.012]), k: urbach }, { interp: 'linear' }),
    ];
}

const CONSTANT_INDEX = { formulaNum: 102, coefficients: [1.5] };
const recordCases = [
    recordCase('declared range', { id: 'SiO2', name: 'SiO2', ...CONSTANT_INDEX, lambdaMin: 0.21, lambdaMax: 6.7, rangeDeclared: true }),
    recordCase('defaulted range is not a declaration', { id: 'g', name: 'g', ...CONSTANT_INDEX, lambdaMin: 0.3, lambdaMax: 2.5, rangeDeclared: false }),
    recordCase('untagged range', { id: 'g', name: 'g', ...CONSTANT_INDEX, lambdaMin: 0.3, lambdaMax: 2.5 }),
    recordCase('inverted range', { id: 'g', name: 'g', ...CONSTANT_INDEX, lambdaMin: 2, lambdaMax: 1, rangeDeclared: true }),
    recordCase('zero-width range', { id: 'g', name: 'g', ...CONSTANT_INDEX, lambdaMin: 1, lambdaMax: 1, rangeDeclared: true }),
    recordCase('table with no stated bounds', { id: 't', name: 'Table', formulaNum: -1, interp: 'pchip', coefficients: [], kTable: [], tabData: [[400, 1.5, 0], [600, 1.6, 0]] }),
    recordCase('linear table', { id: 't', name: 'Table', formulaNum: -1, interp: 'linear', coefficients: [], kTable: [], tabData: [[400, 1.5, 0.1], [450, 1.52, 0], [600, 1.6, 0.05], [900, 1.55, 0.2]] }),
    recordCase('table with bounds inside its rows', { id: 't', name: 'Table', formulaNum: -1, lambdaMin: 0.45, lambdaMax: 0.55, rangeDeclared: true, coefficients: [], kTable: [], tabData: [[400, 1.5, 0], [500, 1.55, 0.01], [600, 1.6, 0]] }),
    recordCase('formula with a k table and no stated range', { id: 'k', name: 'k', formulaNum: 1, coefficients: [1, 0, 0, 0, 0, 0], rangeDeclared: false, kTable: [{ lam_um: 0.4, k: 1e-7 }, { lam_um: 0.9, k: 2e-7 }] }),
    recordCase('formula with a k table, wrong unit', { id: 'w', name: 'w', formulaNum: 1, coefficients: [1, 0, 0, 0, 0, 0], lambdaMin: 0.4, lambdaMax: 0.8, rangeDeclared: true, kTable: [{ lam_um: 1.0, k: 1e-7 }, { lam_um: 2.0, k: 2e-7 }] }),
    recordCase('formula with a linear k table and a negative k', { id: 'f', name: 'f', formulaNum: 202, coefficients: [0.5, 1.1, 0.02, 0.3, 0.1], lambdaMin: 0.3, lambdaMax: 2, rangeDeclared: true, interp: 'linear', kTable: [{ lam_um: 0.3, k: 0.01 }, { lam_um: 0.8, k: -0.002 }, { lam_um: 1.4, k: 0.2 }, { lam_um: 2, k: 0.05 }] }),
    recordCase('formula with a PCHIP k table', { id: 'f', name: 'f', formulaNum: 101, coefficients: [1, 0.7, 0.005, 0.4, 0.02], lambdaMin: 0.3, lambdaMax: 2, rangeDeclared: true, interp: 'pchip', kTable: [{ lam_um: 0.3, k: 0.01 }, { lam_um: 0.5, k: 0.002 }, { lam_um: 0.9, k: 0.2 }, { lam_um: 1.5, k: 0.05 }, { lam_um: 2, k: 0.07 }] }),
    recordCase('one-row k table', { id: 'f', name: 'f', formulaNum: 102, coefficients: [1.6], rangeDeclared: false, kTable: [{ lam_um: 0.6, k: 0.1 }] }),
    recordCase('formula number with no evaluator', { id: 'u', name: 'u', formulaNum: 14, coefficients: [1, 2, 3], lambdaMin: 0.3, lambdaMax: 2, rangeDeclared: true }),
    recordCase('table with no usable row', { id: 'e', name: 'e', formulaNum: -1, coefficients: [], kTable: [], tabData: [[null, 1.5, 0], [500, null, 0]] }),
    ...fitCases(),
];

// Database pages, imported as the browser imports them: a table page as its
// rows, a formula page as its formula, with its k table when it has one.
const chosenPages = [
    ...spread(tablePages, 5),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(number =>
        spread(formulaPages.filter(({ mat }) => mat.riiFormulaNum === number), 2)),
    ...spread(formulaPagesWithK, 4),
];
for (const { mat, page, book } of chosenPages) {
    let entry;
    try { entry = riiToMaterialEntry(mat, page, book); } catch { continue; }
    if (!entry) continue;
    // eslint-disable-next-line no-unused-vars
    const { fetchedDate, sourceUrl, ...record } = entry;
    recordCases.push(recordCase(`database page ${mat.dataPath}`, record));
}

write(join(CRATE, 'tests', 'data', 'records.json'), {
    source: `${provenance} Records are what a user catalog stores; n and k from catalogManager/dispersion.js makeGetNK, range from materialRange.js materialRangeNm.`,
    cases: recordCases,
}, { oneLinePer: 'cases' });

// ── Range and coverage over the library ────────────────────────────────────

const byId = Object.fromEntries(MATERIALS.map(material => [material.id, { id: material.id, material: catalog[material.id] }]));
const idsOf = ids => ids.map(id => byId[id]);

const COVERAGE_LISTS = [
    ['a coating on BK7 in air', ['Air', 'TiO2', 'SiO2', 'BK7']],
    ['three metals', ['Ag', 'Au', 'Cr']],
    ['the whole library', MATERIALS.map(material => material.id)],
    ['formula materials only', ['SiO2', 'MgF2', 'Al2O3', 'NOA61']],
    ['air alone', ['Air']],
    ['a material listed twice', ['TiO2', 'SiO2', 'TiO2']],
    ['nothing', []],
];
const SPANS = [[300, 900], [150, 2500], [400, 800], [800, 400], [350, 20000], [1e6, 2e6]];

const coverageCases = [];
for (const [label, ids] of COVERAGE_LISTS) {
    const materials = idsOf(ids);
    for (const span of SPANS) {
        const { offenders, covered } = materialsRangeCoverage(materials, span);
        coverageCases.push({
            label, ids, evaluated: span,
            offenders: offenders.map(o => ({ id: o.id, name: o.name, range_nm: o.rangeNm, held_flat: o.heldFlat })),
            covered,
            clamped: clampToCovered(covered, span),
            clamped_lambda: [100, 350, 550, 1000, 2600, 12000].map(lam => [lam, clampLambdaToCovered(covered, lam)]),
            regions: uncoveredMaterialRegions(materials, span)
                .map(region => ({ x0: region.x0, x1: region.x1, materials: region.materials })),
        });
    }
}

write(join(CRATE, 'tests', 'data', 'range.json'), {
    source: `${provenance} materialRange.js over the built-in catalog's records.`,
    library: MATERIALS.map(material => ({ id: material.id, range_nm: materialRangeNm(catalog[material.id]) })),
    coverage: coverageCases,
}, { oneLinePer: 'coverage' });

console.log('done');
