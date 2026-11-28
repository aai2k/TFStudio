// Records what the JavaScript TFStudio's least-squares engine computes for the designs of its
// fixture corpus, into crates/tf-merit/tests/data/jacobian.json: the residuals, the analytic
// Jacobian over the free layers, the gradient of the merit and the merit, at the engine's own
// start. The Rust tests read that file, so they run without the JavaScript app.
//
//   node tools/reference/jacobian.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each design is loaded the way merit.mjs loads it. A design lit by a cone of angles is
// left out, since the cone average is not ported, and environments are dropped.
//
// Six lists of rows are run on each design, as merit.mjs makes them:
//   own       the rows the design file holds
//   plain     rows that read single wavelengths and bands, thickness rows, the constant and
//             the math rows over them, in the several ways a row can be set
//   extremum  worst-case rows, the wavelength of a band's peak or dip, and math rows that read
//             one
//   declined  a row an old OPGT names by type, which the analytic Jacobian cannot chain
//   fieldDeclined, fieldQuiet  a peak-field row that scores, which the analytic Jacobian
//             cannot take, and one that scores nothing, which it can
// A few designs are also run in each surface mode and way of scoring (front or back alone,
// symmetric, both coatings independent, a single side scored as the whole part); one with no
// back coating is given the front coating reversed as its back, and the back layers used are
// recorded.
// A number that is not finite is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'jacobian.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { DLSOptimizer, makeOperand, makeConeSpec, coneIsActive } = await load('src/utils/physics/optimizer.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? Number(value.toPrecision(15)) : null);

function row(id, type, fields = {}) {
    return makeOperand({ id, type, ...fields });
}

// The rows merit.mjs calls good, less the ones whose slope is taken apart below.
function goodRows() {
    const band = { lambdaStart: 450, lambdaEnd: 650 };
    const rows = [
        row('t', 'T', { lambdaStart: 550, lambdaEnd: 550, target: 0.9, weight: 1 }),
        row('r30s', 'R', { lambdaStart: 550, lambdaEnd: 550, aoi: 30, pol: 's', target: 0.02, weight: 2 }),
        row('a45p', 'A', { lambdaStart: 600, lambdaEnd: 600, aoi: 45, pol: 'p', target: 0.001, weight: 0.5 }),
        row('ts', 'TS', { lambdaStart: 520, lambdaEnd: 520, aoi: 20, pol: 'p', target: 0.9 }),
        row('rp', 'RP', { lambdaStart: 520, lambdaEnd: 520, aoi: 20, pol: 's', target: 0.05 }),
        row('as', 'AS', { lambdaStart: 480, lambdaEnd: 480, aoi: 10, pol: 'avg', target: 0 }),
        row('tav', 'TAV', { ...band, target: 0.95, weight: 3 }),
        row('rav30', 'RAV', { lambdaStart: 400, lambdaEnd: 700, aoi: 30, pol: 's', target: 0.01, weight: 2 }),
        row('aav45', 'AAV', { lambdaStart: 500, lambdaEnd: 600, aoi: 45, target: 0 }),
        row('tavback', 'TAV', { lambdaStart: 650, lambdaEnd: 450, target: 0.9 }),
        row('tav11', 'TAV', { ...band, target: 0.9, bandPoints: 11 }),
        row('rav10', 'RAV', { ...band, target: 0.02, flag: -10 }),
        row('tav1', 'TAV', { lambdaStart: 500, lambdaEnd: 600, target: 0.9, flag: 1 }),
        row('tgt', 'TGT', { ...band, target: 0.9, weight: 2 }),
        row('rgt', 'RGT', { ...band, target: 0.1, targetEnd: 0.02, rampPoints: 21, aoi: 20, pol: 'p' }),
        row('agt', 'AGT', { ...band, target: 0 }),
        row('tmn', 'TMN', { ...band, target: 0.9, weight: 2 }),
        row('tmx', 'TMX', { lambdaStart: 500, lambdaEnd: 600, target: 0.5 }),
        row('rmn', 'RMN', { ...band, target: 0.001 }),
        row('rmx', 'RMX', { ...band, aoi: 30, target: 0.02, weight: 2 }),
        row('rmxs', 'RMX', { ...band, aoi: 40, pol: 's', target: 0.02 }),
        row('amn', 'AMN', { ...band, target: 0 }),
        row('amx', 'AMX', { ...band, target: 0.01 }),
        row('tmxfine', 'TMX', { lambdaStart: 550, lambdaEnd: 560, target: 0.9, flag: 2 }),
        row('mxwt', 'MXWT', { ...band, target: 550 }),
        row('mnwt', 'MNWT', { ...band, target: 500 }),
        row('mxwr', 'MXWR', { ...band, target: 600 }),
        row('mnwr', 'MNWR', { ...band, aoi: 20, target: 550, weight: 2 }),
        row('mxwa', 'MXWA', { ...band, target: 550 }),
        row('mnwas', 'MNWA', { ...band, pol: 's', aoi: 30, target: 550 }),
        // Rows read in decibels and in density, and math rows over them.
        row('tdb', 'TDB', { lambdaStart: 550, lambdaEnd: 550, target: -20, weight: 1 }),
        row('tdb45p', 'TDB', { lambdaStart: 600, lambdaEnd: 600, aoi: 45, pol: 'p', target: -0.1, weight: 2 }),
        row('tdbmn', 'TDBMN', { ...band, target: -3 }),
        row('tdbmx', 'TDBMX', { ...band, aoi: 30, target: -30 }),
        row('rdbmx', 'RDBMX', { ...band, target: -20, weight: 2 }),
        row('odmn', 'ODMN', { ...band, target: 0.05 }),
        row('tdbmnfine', 'TDBMN', { lambdaStart: 550, lambdaEnd: 560, target: -1, flag: 2 }),
        row('tdbdiff', 'DIFF', { target: 0, refId1: 'tdb', refId2: 'tdb45p' }),
        // Weighted integrals.
        row('tiw', 'TIW', { ...band, target: 0.9, source: { id: 'D65' }, detector: { id: 'photopic' } }),
        row('riw', 'RIW', { lambdaStart: 400, lambdaEnd: 1100, target: 0.03, source: { id: 'AM1.5G' }, detector: { id: 'flat' } }),
        row('aiw', 'AIW', { ...band, aoi: 30, pol: 's', target: 0, source: { id: 'blackbody', T: 3000 } }),
        row('tiwcustom', 'TIW', { ...band, target: 0.7, source: { id: 'custom', table: [[600, 3], [450, 1], [650, 0.5]] }, detector: { id: 'custom', table: [[440, 1], [560, 2], [700, 1]] } }),
        row('tiwnothing', 'TIW', { lambdaStart: 900, lambdaEnd: 1000, target: 0.5, source: { id: 'D65' }, detector: { id: 'photopic' } }),
        row('tiwdiff', 'DIFF', { target: 0, refId1: 'tiw', refId2: 'tiwcustom' }),
        row('logmix', 'DIFF', { target: 0, refId1: 'tdbmn', refId2: 'tdbmx' }),
        row('tt', 'TT', { target: 500, weight: 1e-6 }),
        row('ttle', 'TT', { target: 300, cmp: 'le', weight: 1e-6 }),
        row('ttge', 'TT', { target: 300, cmp: 'ge', weight: 1e-6 }),
        row('mnt', 'MNT', { lambdaStart: 1, lambdaEnd: 3, target: 50, weight: 1e-6 }),
        row('mxt', 'MXT', { lambdaStart: 1, lambdaEnd: 99, target: 200, weight: 2e-6 }),
        row('mntnone', 'MNT', { lambdaStart: 50, lambdaEnd: 60, target: 50, weight: 1e-6 }),
        row('cons', 'CONS', { target: 2 }),
        row('blnk', 'BLNK', { comment: 'a comment' }),
        row('dmfs', 'DMFS', {}),
        row('off', 'TAV', { ...band, target: 0.5, enabled: false }),
        row('zero', 'RAV', { ...band, target: 0.5, weight: 0 }),
        row('opgt', 'OPGT', { target: 0.9, refId: 'tav', weight: 1 }),
        row('oplt', 'OPLT', { target: 0.01, refId: 'rav30', weight: 1 }),
        row('opva', 'OPVA', { target: 0.9, refId: 'tgt' }),
        row('diff', 'DIFF', { target: 0, refId1: 'tav', refId2: 'tav11' }),
        row('abso', 'ABSO', { target: 0.01, refId: 'diff' }),
        row('abgt', 'ABGT', { target: 0.5, refId: 'tav' }),
        row('ablt', 'ABLT', { target: 0.001, refId: 'diff' }),
        row('summ', 'SUMM', { target: 1, refId1: 'tav', refId2: 'rav10' }),
        row('prod', 'PROD', { target: 1, refId1: 'tav', refId2: 'cons' }),
        row('chain', 'OPLT', { target: 1, refId: 'summ' }),
        row('wavemath', 'OPGT', { target: 500, refId: 'mxwt' }),
        row('mixed', 'SUMM', { target: 551, refId1: 'mxwt', refId2: 'tav' }),
        // Math rows over the thickness rows and a worst case, and ones that read a row twice.
        row('mntmath', 'OPGT', { target: 80, refId: 'mnt' }),
        row('tmnmath', 'DIFF', { target: 0, refId1: 'tmn', refId2: 'tav' }),
        row('twice', 'PROD', { target: 0.5, refId1: 'tav', refId2: 'tav' }),
        row('absneg', 'ABSO', { target: 0.2, refId: 'opva' }),
    ];
    return rows;
}

// The rows whose value or slope comes from an extremum search, and the rows they read.
const EXTREMUM_ONLY = [
    'tmn', 'tmx', 'rmn', 'rmx', 'rmxs', 'amn', 'amx', 'tmxfine',
    'mxwt', 'mnwt', 'mxwr', 'mnwr', 'mxwa', 'mnwas', 'wavemath', 'mixed', 'tmnmath',
    'tdbmn', 'tdbmx', 'rdbmx', 'odmn', 'tdbmnfine', 'logmix',
];
const EXTREMUM_READS = ['tav'];

function lists() {
    const all = goodRows();
    const extremumRows = all.filter(r => EXTREMUM_ONLY.includes(r.id) || EXTREMUM_READS.includes(r.id));
    const plain = all.filter(r => !EXTREMUM_ONLY.includes(r.id));
    const legacy = row('legacy', 'OPGT', { lambdaStart: 450, lambdaEnd: 650, target: 2, baseType: 'TAV', weight: 1 });
    delete legacy.refId;
    const tav = () => row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 });
    return {
        plain,
        extremum: extremumRows,
        declined: [tav(), legacy],
        // The phase, group delay, GDD and TOD rows and their flatness rows.
        phase: [
            row('pr', 'PR', { lambdaStart: 550, lambdaEnd: 550, pol: 's', target: 20, weight: 1 }),
            row('pravg', 'PR', { lambdaStart: 520, lambdaEnd: 520, aoi: 20, pol: 'avg', target: -150, weight: 2 }),
            row('pt', 'PT', { lambdaStart: 600, lambdaEnd: 600, aoi: 30, pol: 'p', target: 10 }),
            row('dpr', 'DPR', { lambdaStart: 550, lambdaEnd: 550, aoi: 40, target: 5 }),
            row('dpt', 'DPT', { lambdaStart: 580, lambdaEnd: 580, aoi: 35, target: 0 }),
            row('gd', 'GD', { lambdaStart: 550, lambdaEnd: 550, pol: 's', target: 3 }),
            row('gdavg', 'GD', { lambdaStart: 560, lambdaEnd: 560, aoi: 25, pol: 'avg', target: 0 }),
            row('gdt', 'GDT', { lambdaStart: 600, lambdaEnd: 600, pol: 'p', aoi: 20, target: 5 }),
            row('gdd', 'GDD', { lambdaStart: 550, lambdaEnd: 550, pol: 's', target: 0, weight: 3 }),
            row('gddt', 'GDDT', { lambdaStart: 570, lambdaEnd: 570, target: 10 }),
            row('tod', 'TOD', { lambdaStart: 550, lambdaEnd: 550, pol: 'p', aoi: 15, target: 0 }),
            row('todt', 'TODT', { lambdaStart: 590, lambdaEnd: 590, target: 0 }),
            row('gdflat', 'GDFLAT', { lambdaStart: 500, lambdaEnd: 600, bandPoints: 13, pol: 's', target: 2 }),
            row('gdtflat', 'GDTFLAT', { lambdaStart: 500, lambdaEnd: 600, bandPoints: 13, aoi: 20, target: 4 }),
            row('gddflat', 'GDDFLAT', { lambdaStart: 500, lambdaEnd: 600, bandPoints: 13, pol: 'p', aoi: 30, target: 0 }),
            row('todflat', 'TODFLAT', { lambdaStart: 500, lambdaEnd: 600, bandPoints: 13, target: 0 }),
            row('gddiff', 'DIFF', { target: 0, refId1: 'gd', refId2: 'gdavg' }),
            row('flatrow', 'OPLT', { target: 5, refId: 'gdflat' }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
        ],
        // Psi, Delta, tan Psi and cos Delta.
        ellipsometry: [
            row('psi', 'PSI', { lambdaStart: 550, lambdaEnd: 550, aoi: 45, target: 30 }),
            row('psinormal', 'PSI', { lambdaStart: 600, lambdaEnd: 600, aoi: 0, target: 45, weight: 2 }),
            row('psi70', 'PSI', { lambdaStart: 480, lambdaEnd: 480, aoi: 70, target: 20 }),
            row('del', 'DEL', { lambdaStart: 550, lambdaEnd: 550, aoi: 45, target: 100, deltaConvention: 'azzam' }),
            row('delreversed', 'DEL', { lambdaStart: 520, lambdaEnd: 520, aoi: 60, target: 250, deltaConvention: 'reversed' }),
            row('delwrap', 'DEL', { lambdaStart: 580, lambdaEnd: 580, aoi: 50, target: 355, deltaConvention: 'azzam' }),
            row('tanpsi', 'TANPSI', { lambdaStart: 550, lambdaEnd: 550, aoi: 55, target: 0.5 }),
            row('cosdel', 'COSDEL', { lambdaStart: 560, lambdaEnd: 560, aoi: 65, target: 0.2, weight: 3 }),
            row('psidiff', 'DIFF', { target: 0, refId1: 'psi', refId2: 'psi70' }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
        ],
        // The colour rows.
        color: (() => {
            const band = { lambdaStart: 380, lambdaEnd: 780 };
            return [
            row('rx', 'RCOL', { ...band, color: 'X', illuminant: 'D65', observer: '2', target: 5 }),
            row('ry', 'RCOL', { ...band, color: 'Y', illuminant: 'D65', observer: '2', target: 4, weight: 2 }),
            row('tz', 'TCOL', { ...band, color: 'Z', illuminant: 'D50', observer: '10', target: 90 }),
            row('tl', 'TCOL', { ...band, color: 'L*', illuminant: 'D50', observer: '10', target: 95 }),
            row('ra', 'RCOL', { ...band, color: 'a*', illuminant: 'D65', observer: '2', target: 0, aoi: 30, pol: 'p' }),
            row('rb', 'RCOL', { ...band, color: 'b*', illuminant: 'A', observer: '2', target: -2, flag: -5 }),
            row('tc', 'TCOL', { ...band, color: 'C*ab', illuminant: 'E', observer: '2', target: 3 }),
            row('rh', 'RCOL', { ...band, color: 'hab', illuminant: 'D65', observer: '2', target: 250, aoi: 20 }),
            row('rx1', 'RCOL', { ...band, color: 'x', illuminant: 'D65', observer: '2', target: 0.31 }),
            row('ty1', 'TCOL', { ...band, color: 'y', illuminant: 'D65', observer: '10', target: 0.33 }),
            row('rup', 'RCOL', { ...band, color: "u'", illuminant: 'D65', observer: '2', target: 0.2 }),
            row('tvp', 'TCOL', { ...band, color: "v'", illuminant: 'D50', observer: '2', target: 0.47 }),
            row('ru', 'RCOL', { ...band, color: 'u', illuminant: 'D65', observer: '2', target: 0.2 }),
            row('tv', 'TCOL', { ...band, color: 'v', illuminant: 'D65', observer: '2', target: 0.3 }),
            row('rus', 'RCOL', { ...band, color: 'u*', illuminant: 'D65', observer: '2', target: 1 }),
            row('tvs', 'TCOL', { ...band, color: 'v*', illuminant: 'D65', observer: '2', target: -1 }),
            row('tcuv', 'TCOL', { ...band, color: 'C*uv', illuminant: 'D65', observer: '2', target: 2 }),
            row('rhuv', 'RCOL', { ...band, color: 'huv', illuminant: 'D65', observer: '2', target: 300 }),
            row('tsuv', 'TCOL', { ...band, color: 'suv', illuminant: 'D65', observer: '2', target: 0.1 }),
            row('rhl', 'RCOL', { ...band, color: 'Hunter L', illuminant: 'D65', observer: '2', target: 20 }),
            row('rha', 'RCOL', { ...band, color: 'Hunter a', illuminant: 'D65', observer: '2', target: 1 }),
            row('thb', 'TCOL', { ...band, color: 'Hunter b', illuminant: 'D65', observer: '2', target: 2 }),
            row('colordiff', 'DIFF', { target: 0, refId1: 'rx', refId2: 'ry' }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
            ];
        })(),
        // The colour rows that search a locus.
        dominant: (() => {
            const band = { lambdaStart: 380, lambdaEnd: 780 };
            return [
            row('tdom', 'TCOL', { ...band, color: 'dominant', illuminant: 'D65', observer: '2', target: 560 }),
            row('rdom', 'RCOL', { ...band, color: 'dominant', illuminant: 'D50', observer: '10', target: 480, aoi: 20 }),
            row('tpur', 'TCOL', { ...band, color: 'purity', illuminant: 'D65', observer: '2', target: 0.1 }),
            row('rpur', 'RCOL', { ...band, color: 'purity', illuminant: 'A', observer: '2', target: 0.2, pol: 's', aoi: 30 }),
            row('domdiff', 'DIFF', { target: 0, refId1: 'tdom', refId2: 'rdom' }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
            ];
        })(),
        complementary: (() => {
            const band = { lambdaStart: 380, lambdaEnd: 780 };
            return [
            row('rcomp0', 'RCOL', { ...band, color: 'complementary', illuminant: 'D65', observer: '2', target: 520 }),
            row('rcomp', 'RCOL', { ...band, color: 'complementary', illuminant: 'E', observer: '10', target: 500, aoi: 15 }),
            row('rpurc', 'RCOL', { ...band, color: 'purity', illuminant: 'D65', observer: '2', target: 0.3, aoi: 15 }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
            ];
        })(),
        cct: (() => {
            const band = { lambdaStart: 380, lambdaEnd: 780 };
            return [
            row('tcct', 'TCOL', { ...band, color: 'CCT', illuminant: 'D65', observer: '2', target: 6500 }),
            row('rcct', 'RCOL', { ...band, color: 'CCT', illuminant: 'A', observer: '10', target: 3000, aoi: 20 }),
            row('tduv', 'TCOL', { ...band, color: 'Duv', illuminant: 'D65', observer: '2', target: 0.005 }),
            row('rduv', 'RCOL', { ...band, color: 'Duv', illuminant: 'D50', observer: '2', target: -0.01, pol: 'p', aoi: 40 }),
            row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
            ];
        })(),
        // The peak field has no chain rule: a row that scores declines the Jacobian, one at
        // weight 0 is a zero row, as is a math row over it at weight 0.
        fieldDeclined: [tav(), row('efmx', 'EFMX', { lambdaStart: 550, aoi: 0, pol: 'avg', target: 2, weight: 1 })],
        fieldQuiet: [
            tav(),
            row('efmx', 'EFMX', { lambdaStart: 550, aoi: 20, pol: 'p', target: 2, weight: 0 }),
            row('efmxdiff', 'DIFF', { target: 0, refId1: 'efmx', refId2: 'tav', weight: 0 }),
        ],
    };
}

// The surface modes and ways of scoring each design is also run in.
const VARIANTS = [
    ['front_only', 'side'], ['front_only', 'total'], ['back_only', 'side'], ['back_only', 'total'],
    ['symmetric', 'side'], ['both_independent', 'side'],
];
const VARIANT_DESIGNS = ['operand-families', 'builtin-bare-ids-qw-mirror', 'absorbing-substrate-both-sides-total'];

// A design in a surface mode: one with no back coating is given its front coating reversed, a
// little thicker, so a back coating has something to optimize.
function variantOf(design, surfaceMode, mfEvalMode) {
    const d = structuredClone(design);
    d.surfaceMode = surfaceMode;
    d.mfEvalMode = mfEvalMode;
    if (!d.backLayers?.length) {
        d.backLayers = [...d.frontLayers].reverse().map((layer, i) => ({
            ...layer, id: `back-${i}`, thickness: Math.round((layer.thickness * 1.1 + 5) * 10) / 10, locked: false,
        }));
    }
    return d;
}

function runEngine(rows, design) {
    const resolve = designMaterialLookup(design);
    let engine;
    try {
        engine = new DLSOptimizer(rows, design, resolve);
    } catch (error) {
        return { error: String(error.message ?? error) };
    }
    const thicknesses = engine.thicknesses.slice();
    const free = thicknesses.map((_, i) => i).filter(i => !engine.lockedMask[i]);
    const comp = engine._evaluate(thicknesses);
    const residuals = engine._residuals(thicknesses, comp);
    const jacobian = engine._analyticJacobian(thicknesses, free, comp);
    return {
        thicknesses,
        free,
        residuals: residuals.map(num),
        jacobian: jacobian ? jacobian.map(r => r.map(num)) : null,
        gradient: engine.gradMF(thicknesses, free).map(num),
        mf: num(engine.mfAt(thicknesses)),
    };
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
const rowLists = lists();
const designs = [];
let nRuns = 0;
for (const name of Object.keys(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-jacobian-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const ids = Object.keys(started.store);
        const design = withHerpinRecords(started.store[ids[0]]);
        if (unresolvedMaterials(design).length) { console.log(`  ${name}: unresolved materials`); continue; }
        if (coneIsActive(makeConeSpec(design.cone || {}))) { console.log(`  ${name}: lit by a cone, left out`); continue; }
        delete design.environments;
        const own = Array.isArray(design.meritOperands) ? design.meritOperands : [];
        const variants = [[design.surfaceMode ?? 'front_only', design.mfEvalMode ?? 'side', design]];
        if (VARIANT_DESIGNS.includes(name)) {
            for (const [surfaceMode, mfEvalMode] of VARIANTS) {
                variants.push([surfaceMode, mfEvalMode, variantOf(design, surfaceMode, mfEvalMode)]);
            }
        }
        const runs = [];
        for (const [surfaceMode, mfEvalMode, d] of variants) {
            const asStored = d === design;
            for (const [list, rows] of [['own', own], ...Object.entries(rowLists)]) {
                if (!rows.length || (list === 'own' && !asStored)) continue;
                const run = {
                    list, surfaceMode, mfEvalMode,
                    backLayers: (d.backLayers ?? []).map(l => ({ material: l.material, thickness: l.thickness, locked: !!l.locked })),
                    ...runEngine(rows, d),
                };
                if (list === 'own') run.rows = rows;
                runs.push(run);
                nRuns++;
            }
        }
        designs.push({ name, runs });
        const done = runs.filter(r => r.jacobian);
        console.log(`  ${name}: ${runs.length} runs, ${done.length} with a Jacobian`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const text = JSON.stringify({
    source: `Written by tools/reference/jacobian.mjs from TFStudio ${jsVersion}. The least-squares engine ` +
        '(DLSOptimizer): _residuals, _analyticJacobian over the free layers, gradMF and mfAt at the engine\'s own start, ' +
        'on each design of the corpus with the rows of the design and three lists of rows made here.',
    lists: rowLists,
    designs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs, ${nRuns} runs`);
