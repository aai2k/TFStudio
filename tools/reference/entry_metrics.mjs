// Records what the JavaScript TFStudio's Coating Library shows of a coating (entryMetrics of
// utils/coatingLibrary/entryProperties.js), into app/src-tauri/tests/data/entry_metrics.json, so the
// Rust test of the `entryMetrics` analysis runs without the JavaScript app.
//
//   node tools/reference/entry_metrics.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. The coatings are
// the built-in library's: the first of each type, and the first two of the types whose figures
// are the centre and the width of a peak or a notch.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'app', 'src-tauri', 'tests', 'data', 'entry_metrics.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { BUILTIN_COATINGS } = await load('src/utils/coatingLibrary/builtin/index.js');
const { entryDesign } = await load('src/utils/coatingLibrary/entryModel.js');
const { entryMetrics, PROPERTY_SETS } = await load('src/utils/coatingLibrary/entryProperties.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const clean = value => (typeof value === 'number' && !Number.isFinite(value) ? null : value);
const normalized = result => JSON.parse(JSON.stringify(result, (key, value) => clean(value)));

const taken = new Map();
const entries = BUILTIN_COATINGS.filter(entry => {
    const have = taken.get(entry.type) ?? 0;
    const limit = ['bandpass', 'notch', 'edge'].includes(entry.type) ? 2 : 1;
    if (have >= limit) return false;
    taken.set(entry.type, have + 1);
    return true;
});

const records = entries.map(entry => {
    const metrics = entryMetrics(entry);
    const { rows, shape, error } = metrics;
    return {
        name: entry.name, type: entry.type,
        request: {
            design: entryDesign(entry), bands: entry.bands, band: entry.band, aoi: entry.aoi,
            polarization: entry.polarization, properties: PROPERTY_SETS[entry.type] || PROPERTY_SETS.other,
        },
        expected: error ? { error } : normalized({ rows, shape }),
    };
});
console.log(`  ${records.length} coatings: ${[...taken.keys()].join(', ')}`);

const text = JSON.stringify({
    source: `Written by tools/reference/entry_metrics.mjs from TFStudio ${jsVersion}. entryMetrics of ` +
        `utils/coatingLibrary/entryProperties.js on built-in coatings. WASM kernel ${tmmWasmActive()}.`,
    records,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
