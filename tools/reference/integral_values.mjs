// Records what the JavaScript TFStudio's Integral Values window computes (computeIntegralValueBatch
// of utils/physics/integralValues.js on the definitions buildIntegralDefinitions makes), into
// crates/tf-merit/tests/data/integral_values.json, so the Rust tests of tf-merit's `integral_value`
// run without the JavaScript app.
//
//   node tools/reference/integral_values.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. The spectra are
// smooth functions on grids of every kind (fine, coarse, uneven, too short for a band), so the
// definitions meet a spectrum that spans their band, one that does not and a band that is empty.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'integral_values.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { buildIntegralDefinitions, integralTable } = await load('src/components/windows/analysis/integralValues/integralModel.js');
const { buildMfePresetList } = await load('src/utils/physics/integralValues/presets.js');

const grid = (start, end, step) => {
    const out = [];
    for (let x = start; x <= end + 1e-9; x += step) out.push(Math.round(x * 1e9) / 1e9);
    return out;
};
const uneven = [...grid(300, 500, 10), ...grid(501, 520, 0.5), ...grid(525, 2600, 25)];

const spectrumOn = (name, lambda) => {
    const T = lambda.map(l => 0.5 + 0.4 * Math.sin(l / 37) * Math.cos(l / 520));
    const R = lambda.map(l => 0.25 * (1 + Math.cos(l / 91)) / 2);
    return { name, lambda, T, R, A: lambda.map((_, i) => 1 - T[i] - R[i]) };
};
const SPECTRA = [
    spectrumOn('fine visible', grid(380, 780, 0.5)),
    spectrumOn('400 to 800, 2 nm', grid(400, 800, 2)),
    spectrumOn('300 to 2600, 5 nm', grid(300, 2600, 5)),
    spectrumOn('450 to 650', grid(450, 650, 1)),
    spectrumOn('uneven', uneven),
    spectrumOn('two points', [500, 600]),
];

const table = (rows) => rows.map(([l, w]) => [l, w]);
const CUSTOM = [
    { key: 'custom_1', label: 'T·blackbody·flat', char: 'T', sourceSpec: { id: 'blackbody', T: 3000 }, detectorSpec: { id: 'flat' }, band: [400, 700] },
    { key: 'custom_2', label: 'R·D50·photopic', char: 'R', sourceSpec: { id: 'D50' }, detectorSpec: { id: 'photopic' }, band: [350, 900] },
    { key: 'custom_3', label: 'T·table·flat', char: 'T', sourceSpec: { id: 'custom', table: table([[430, 1], [560, 3], [700, 2], [760, 0.5]]) }, detectorSpec: { id: 'flat' }, band: [300, 1000] },
    { key: 'custom_4', label: 'A·E·table', char: 'A', sourceSpec: { id: 'E' }, detectorSpec: { id: 'custom', table: table([[500, 0.2], [650, 1], [900, 0.4]]) }, band: [380, 780] },
    { key: 'custom_5', label: 'T·E·photopic beyond', char: 'T', sourceSpec: { id: 'E' }, detectorSpec: { id: 'photopic' }, band: [900, 1000] },
    { key: 'custom_6', label: 'R·A·flat', char: 'R', sourceSpec: { id: 'A' }, detectorSpec: { id: 'flat' }, band: [300, 1000] },
    { key: 'custom_7', label: 'T·custom without a table', char: 'T', sourceSpec: { id: 'custom' }, detectorSpec: { id: 'flat' }, band: [450, 650] },
    { key: 'custom_8', label: 'T·AM1.5G·flat', char: 'T', sourceSpec: { id: 'AM1.5G' }, detectorSpec: { id: 'flat' }, band: [250, 2700] },
    { key: 'custom_9', label: 'A·D65·photopic', char: 'A', sourceSpec: { id: 'D65' }, detectorSpec: { id: 'photopic' }, band: [500, 500] },
];

// What the backend is given for a definition: its specs and band, as the Merit Function Editor
// names an integral. The built-in ones are the JavaScript's own mapping from a weighting to them.
const given = buildMfePresetList(CUSTOM).map(({ key, char, sourceSpec, detectorSpec, band }) => ({
    key, char, sourceSpec, detectorSpec, band,
}));
const results = SPECTRA.map(spectrum => {
    const { definitions, results: byKey } = integralTable(spectrum, CUSTOM);
    return Object.fromEntries(definitions.map(({ key }) => [key, byKey[key]]));
});
if (given.length !== buildIntegralDefinitions(CUSTOM).length) throw new Error('the definitions differ in number');

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({
    source: `tfstudio ${jsVersion}: computeIntegralValueBatch`,
    spectra: SPECTRA, definitions: given, results,
}));
console.log(`wrote ${SPECTRA.length} spectra x ${given.length} integrals to ${OUT}`);
