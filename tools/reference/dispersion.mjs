// Records what the JavaScript TFStudio computes for the derivatives of n and k of a
// material with respect to angular frequency, into
// crates/tf-optics/tests/data/dispersion.json. The Rust tests read that file, so
// they run without the JavaScript app.
//
//   node tools/reference/dispersion.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is
// only read. Run tools/reference/materials.mjs first: the catalog records come from
// crates/tf-materials/tests/data/records.json, so both programs read the same ones.
//
// For every built-in material and every catalog record that resolves, at a
// wavelength grid and at each knot of its tables on either side: the jet
// [n + ik, d/dw, (d2/dw2)/2, (d3/dw3)/6] of materialOmegaResponse (w in rad/fs,
// the wavelength in nm), null where the material has no third-order derivatives,
// and whether the wavelength is inside the material's data and on a knot.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const MATERIALS_DIR = join(JS_DIR, 'src', 'utils', 'materials');
const load = file => import(pathToFileURL(join(MATERIALS_DIR, file)).href);

const { materialOmegaResponse } = await load('materialDispersion.js');
const { makeGetNK } = await load('catalogManager/dispersion.js');
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const builtin = JSON.parse(readFileSync(join(REPO, 'crates', 'tf-materials', 'data', 'builtin.json'), 'utf8'));
const records = JSON.parse(readFileSync(join(REPO, 'crates', 'tf-materials', 'tests', 'data', 'records.json'), 'utf8'));

const logGrid = (from, to, count) =>
    Array.from({ length: count }, (_, i) => from * Math.pow(to / from, i / (count - 1)));

// At most this many knots of one material are sampled, evenly spread, so the file
// stays small; a table of hundreds of rows is a handful of cases.
const MAX_KNOTS = 20;

// The knots of a record's tables in nm, and the ends of an active dispersion fit, where the
// material changes model.
function knotsOf(record) {
    const knots = [
        ...(record.tabData ?? []).map(row => row[0]),
        ...(record.kTable ?? []).map(row => row.lam_um * 1000),
        ...(record.dispersionFit?.active ? record.dispersionFit.rangeNm : []),
    ].filter(Number.isFinite).sort((a, b) => a - b);
    if (knots.length <= MAX_KNOTS) return knots;
    return Array.from({ length: MAX_KNOTS }, (_, i) => knots[Math.floor(i * knots.length / MAX_KNOTS)]);
}

function grid(record) {
    const knots = knotsOf(record);
    const lo = record.lambdaMin != null ? record.lambdaMin * 1000 : 300;
    const hi = record.lambdaMax != null ? record.lambdaMax * 1000 : 3000;
    const wavelengths = new Set([
        ...logGrid(Math.max(Math.min(lo, ...knots, 400) / 2, 1), Math.max(hi, ...knots, 800) * 2, 40),
        ...knots, ...knots.map(k => k + 0.37), lo, hi,
    ]);
    return [...wavelengths].sort((a, b) => a - b);
}

const jetOf = response => (response.jet ? response.jet.map(([re, im]) => [re, im]) : null);
const finite = jet => (jet && jet.every(pair => pair.every(Number.isFinite)) ? jet : null);

function record(id, rec) {
    const getNK = makeGetNK(rec);
    if (!getNK) return null;
    const material = { ...rec, getNK };
    const at = (lam, side) => materialOmegaResponse(material, lam, side);
    const wavelengths = grid(rec);
    const responses = wavelengths.map(lam => at(lam));
    const knots = [...new Set(knotsOf(rec))].sort((a, b) => a - b);
    return {
        id,
        wavelengths_nm: wavelengths,
        jets: responses.map(r => finite(jetOf(r))),
        in_range: responses.map(r => r.inRange),
        on_knot: responses.map(r => r.onKnot),
        knots_nm: knots,
        left: knots.map(lam => finite(jetOf(at(lam, 'left')))),
        right: knots.map(lam => finite(jetOf(at(lam, 'right')))),
        mean: knots.map(lam => finite(jetOf(at(lam)))),
    };
}

const out = {
    source: `TFStudio ${jsVersion}, tools/reference/dispersion.mjs`,
    builtin: builtin.materials.map(rec => record(rec.id, rec)).filter(Boolean),
    records: records.cases.filter(c => c.resolves).map(c => record(c.label, c.record)).filter(Boolean),
};

const dir = join(REPO, 'crates', 'tf-optics', 'tests', 'data');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'dispersion.json'), JSON.stringify(out));
const count = list => list.reduce((sum, m) => sum + m.wavelengths_nm.length, 0);
console.log(`${out.source}: ${out.builtin.length} built-in materials, ${out.records.length} records, ` +
    `${count(out.builtin) + count(out.records)} wavelengths`);
