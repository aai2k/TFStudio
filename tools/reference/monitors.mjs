// Records the JavaScript TFStudio's monitor readings in crates/tf-merit/tests/data/monitors.json
// so the Rust tests of `monitor_values` run without the JavaScript app. Left edges use the left
// crossing from the reference scan directly.
//
//   node tools/reference/monitors.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository, or
// from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read.
//
// Each design is read by every monitor of one list. A reading that is not a number is written as
// null.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'monitors.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { computeMonitor, MONITOR_FLAG } = await load('src/utils/physics/statusMonitorEvaluation.js');
const { buildEvalContext } = await load('src/utils/physics/optimizer.js');
const { bandCrossings } = await load('src/utils/synthesis/qualifiers/bandScan.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const layers = (list, prefix) => list.map(([material, thickness], i) => ({ id: `${prefix}${i}`, material, thickness, locked: false }));
const part = (name, surfaceMode, front, back, extra = {}) => ({
    tfs_version: '1.0', id: `monitors-${name}`, name, incidentMedium: 'Air', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1 }, surfaceMode, mfEvalMode: 'side',
    frontLayers: layers(front, 'f'), backLayers: layers(back, 'b'), referenceWavelength: 550, notes: '', ...extra,
});

const qw = n => 550 / (4 * n);
const mirror = Array.from({ length: 4 }, () => [['TiO2', qw(2.4)], ['MgF2', qw(1.38)]]).flat();
const ar4 = [['SiO2', 94], ['TiO2', 116], ['SiO2', 31], ['TiO2', 13]];
// A thick spacer between two mirrors: a narrow pass band in a stop band.
const filter = [...mirror, ['SiO2', 2 * qw(1.46)], ...[...mirror].reverse()];

const DESIGNS = {
    mirror: part('mirror', 'front_only', mirror, []),
    ar4: part('ar4', 'front_only', ar4, []),
    'both sides': part('both sides', 'both_independent', ar4, ar4.slice().reverse()),
    'back only': part('back only', 'back_only', [], ar4),
    'front, scored whole': part('front whole', 'front_only', ar4, [], { mfEvalMode: 'total' }),
    symmetric: part('symmetric', 'symmetric', mirror, mirror.slice().reverse()),
    filter: part('filter', 'front_only', filter, []),
};

const spectral = (type, qty, extra) => ({ type, qty, aoi: 0, pol: 'avg', lambda: 550, lambdaStart: 400, lambdaEnd: 800, ...extra });
const MONITORS = [
    spectral('point', 'T'), spectral('point', 'R'), spectral('point', 'A'),
    spectral('point', 'R', { pol: 's', aoi: 45, lambda: 600 }),
    spectral('point', 'T', { pol: 'p', aoi: 60, lambda: 480 }),
    spectral('avg', 'T'), spectral('avg', 'R', { lambdaStart: 450, lambdaEnd: 650 }),
    spectral('avg', 'A', { aoi: 30, pol: 's' }),
    spectral('min', 'T'), spectral('max', 'R'), spectral('max', 'T', { lambdaStart: 500, lambdaEnd: 600 }),
    spectral('integral', 'T', { source: { id: 'D65' }, detector: { id: 'photopic' }, lambdaStart: 380, lambdaEnd: 780 }),
    spectral('integral', 'R'),
    spectral('fwhm', 'R'), spectral('fwhm', 'T', { lambdaStart: 480, lambdaEnd: 620 }),
    spectral('fwhm', 'T', { lambdaStart: 400, lambdaEnd: 700, level: 0.25 }),
    spectral('edgeLeft', 'R'), spectral('edgeRight', 'R'),
    spectral('edgeLeft', 'T', { direction: 'min', lambdaStart: 400, lambdaEnd: 700 }),
    spectral('fwhm', 'R', { aoi: 30, pol: 'p' }),
    spectral('fwhm', 'R', { lambdaStart: 0, lambdaEnd: 700 }),
    { type: 'MXWT', lambdaStart: 400, lambdaEnd: 800, aoi: 0, pol: 'avg' },
    { type: 'MXWR', lambdaStart: 400, lambdaEnd: 800, aoi: 0, pol: 'avg' },
    { type: 'MNWT', lambdaStart: 400, lambdaEnd: 800, aoi: 20, pol: 's' },
    { type: 'MNWA', lambdaStart: 400, lambdaEnd: 800, aoi: 0, pol: 'avg' },
    { type: 'GD', lambda: 550, aoi: 0, pol: 'avg' }, { type: 'GDD', lambda: 600, aoi: 0, pol: 's' },
    { type: 'TOD', lambda: 600, aoi: 0, pol: 'p' }, { type: 'GDT', lambda: 600, aoi: 10, pol: 'avg' },
    { type: 'PR', lambda: 550, aoi: 0, pol: 'avg' }, { type: 'PT', lambda: 550, aoi: 0, pol: 's' },
    { type: 'GDFLAT', lambdaStart: 500, lambdaEnd: 600, aoi: 0, pol: 'avg', target: 0 },
    { type: 'EFMX', lambda: 550, aoi: 0, pol: 'avg' },
    { type: 'PSI', lambda: 550, aoi: 45 }, { type: 'DEL', lambda: 550, aoi: 45 },
    { type: 'TT' }, { type: 'STR' },
    { type: 'MNT', layerStart: 1, layerEnd: 4 }, { type: 'MXT' }, { type: 'MNT', layerStart: 2, layerEnd: 3 },
    ...['layerCount', 'totalThickness', 'materialCount', 'minThickness', 'maxThickness'].map(fact => ({ type: 'fact', fact })),
    { type: 'nonsense' },
];

const readings = [];
for (const [name, design] of Object.entries(DESIGNS)) {
    const resolveMaterial = designMaterialLookup(design);
    readings.push({
        name, design,
        values: MONITORS.map(monitor => {
            // Read the left crossing directly because the legacy monitor can fall back to the right.
            const value = monitor.type === 'edgeLeft'
                ? bandCrossings({ ...monitor, kind: 'EDGE_LAMBDA', channel: monitor.qty, flag: MONITOR_FLAG },
                    buildEvalContext(design, resolveMaterial)).left()
                : computeMonitor(monitor, design, resolveMaterial);
            return Number.isFinite(value) ? value : null;
        }),
    });
    const found = readings[readings.length - 1].values.filter(v => v !== null).length;
    console.log(`  ${name}: ${found} of ${MONITORS.length} read`);
}

const text = JSON.stringify({
    source: `Written by tools/reference/monitors.mjs from TFStudio ${jsVersion}. ` +
        `computeMonitor for status readings and bandCrossings.left for left edges. WASM kernel ${tmmWasmActive()}.`,
    monitors: MONITORS, designs: readings,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB`);
