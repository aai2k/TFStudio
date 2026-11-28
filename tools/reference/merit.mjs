// Records what the JavaScript TFStudio's merit function computes for the designs of its
// fixture corpus, into crates/tf-merit/tests/data/merit.json. The Rust tests read that
// file, so they run without the JavaScript app.
//
//   node tools/reference/merit.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each design is loaded the way ellipsometry.mjs loads it. A design lit by a cone of
// angles is left out, since the cone average is not ported.
//
// For each design four lists of rows are evaluated with evaluateOperands, once as the rows
// stand (the default grid) and once with the band sample counts of the design's fringes
// (withFringeSampleCounts, the grid the Merit Function Editor reads a design on):
//   own     the rows the design file holds
//   good    one row of each kind this program evaluates, in the several ways a row can be set
//   plain   the same without the rows that read a wavelength
//   errors  rows that cannot be scored: a reference cycle, a missing row, a disabled row, a
//           comment and a type nobody knows
// For each: the value and whether there is an error, where each worst-case row found its
// extremum, the mean level a delay flatness row achieves, calcMF, calcOMF, mfWeightDenominator, the unit scale of each row, each row's share
// of the merit, and for the fringe run the sample counts the rows were given. The grids of a
// few band rows are recorded in full, since they do not depend on the design.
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
const OUT = join(REPO, 'crates', 'tf-merit', 'tests', 'data', 'merit.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const {
    makeOperand, evaluateOperands, calcMF, calcOMF, mfWeightDenominator, buildEvalContext,
    operandEvaluationErrors, operandExtremumLambdas, operandBandLevels, operandContributions, residualScaleIn,
    withFringeSampleCounts, operandSampleLambdas, makeConeSpec, coneIsActive,
} = await load('src/utils/physics/optimizer.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);

// A row as the merit table makes it.
function row(id, type, fields = {}) {
    return makeOperand({ id, type, ...fields });
}

// One row of each kind this program evaluates, set in the ways a row can be set.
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
        // Rows read in decibels and in density.
        row('tdb', 'TDB', { lambdaStart: 550, lambdaEnd: 550, target: -20, weight: 1 }),
        row('tdb45p', 'TDB', { lambdaStart: 600, lambdaEnd: 600, aoi: 45, pol: 'p', target: -0.1, weight: 2 }),
        row('tdbmn', 'TDBMN', { ...band, target: -3 }),
        row('tdbmx', 'TDBMX', { ...band, aoi: 30, target: -30 }),
        row('rdbmx', 'RDBMX', { ...band, target: -20, weight: 2 }),
        row('odmn', 'ODMN', { ...band, target: 0.05 }),
        row('tdbmnfine', 'TDBMN', { lambdaStart: 550, lambdaEnd: 560, target: -1, flag: 2 }),
        row('tdbdiff', 'DIFF', { target: 0, refId1: 'tdb', refId2: 'tdb45p' }),
        // Weighted integrals, with each source and detector.
        row('tiw', 'TIW', { ...band, target: 0.9, source: { id: 'D65' }, detector: { id: 'photopic' } }),
        row('riw', 'RIW', { lambdaStart: 400, lambdaEnd: 1100, target: 0.03, source: { id: 'AM1.5G' }, detector: { id: 'flat' } }),
        row('aiw', 'AIW', { ...band, aoi: 30, pol: 's', target: 0, source: { id: 'blackbody', T: 3000 } }),
        row('tiwa', 'TIW', { ...band, source: { id: 'A' }, detector: { id: 'photopic' }, target: 0.8, weight: 2 }),
        row('tiw50', 'TIW', { ...band, source: { id: 'D50' }, target: 0.8, bandPoints: 11 }),
        row('tiwcustom', 'TIW', { ...band, target: 0.7, source: { id: 'custom', table: [[600, 3], [450, 1], [650, 0.5]] }, detector: { id: 'custom', table: [[440, 1], [560, 2], [700, 1]] } }),
        row('tiwplain', 'TIW', { ...band, target: 0.9 }),
        row('tiwnothing', 'TIW', { lambdaStart: 900, lambdaEnd: 1000, target: 0.5, source: { id: 'D65' }, detector: { id: 'photopic' } }),
        row('tiwdiff', 'DIFF', { target: 0, refId1: 'tiw', refId2: 'tiwa' }),
        // The peak field inside the coating.
        row('efmx', 'EFMX', { lambdaStart: 550, lambdaEnd: 550, aoi: 0, pol: 'avg', target: 2, weight: 1 }),
        row('efmxp', 'EFMX', { lambdaStart: 600, lambdaEnd: 600, aoi: 30, pol: 'p', target: 1.5, weight: 0.5 }),
        row('efmxs', 'EFMX', { lambdaStart: 480, lambdaEnd: 480, aoi: 45, pol: 's', target: 1 }),
        row('efmxdiff', 'DIFF', { target: 0, refId1: 'efmx', refId2: 'efmxp' }),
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
        row('legacy', 'OPGT', { lambdaStart: 450, lambdaEnd: 650, target: 0.9, baseType: 'TAV' }),
    ];
    // An old OPGT names the row it reads by type, and carries no refId.
    delete rows.at(-1).refId;
    return rows;
}

// Rows that cannot be scored.
function errorRows() {
    return [
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
        row('loopa', 'OPVA', { target: 0, refId: 'loopb' }),
        row('loopb', 'OPVA', { target: 0, refId: 'loopa' }),
        row('gap', 'OPVA', { target: 0, refId: 'nothing' }),
        row('off', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.5, enabled: false }),
        row('readsoff', 'OPVA', { target: 0, refId: 'off' }),
        row('blnk', 'BLNK', {}),
        row('readsblnk', 'OPVA', { target: 0, refId: 'blnk' }),
        row('unknown', 'QQQ', { target: 0 }),
        row('readsunknown', 'OPVA', { target: 0, refId: 'unknown' }),
        // A fit target taken from the back has nothing to be scored against.
        row('psiback', 'PSI', { lambdaStart: 550, lambdaEnd: 550, aoi: 45, target: 30, measurementSide: 'back' }),
    ];
}

// The phase and group-delay rows, in a list of their own: where a material has no third-order
// derivatives or the wavelength is outside its data a row is an error, which would make the
// merit of any list it stood in infinite.
function phaseRows() {
    const band = { lambdaStart: 500, lambdaEnd: 600, bandPoints: 13 };
    return [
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
        row('gdflat', 'GDFLAT', { ...band, pol: 's', target: 2 }),
        row('gdtflat', 'GDTFLAT', { ...band, aoi: 20, target: 4 }),
        row('gddflat', 'GDDFLAT', { ...band, pol: 'p', aoi: 30, target: 0 }),
        row('gddtflat', 'GDDTFLAT', { ...band, target: 0 }),
        row('todflat', 'TODFLAT', { ...band, target: 0 }),
        row('todtflat', 'TODTFLAT', { ...band, pol: 's', target: 0 }),
        row('gddiff', 'DIFF', { target: 0, refId1: 'gd', refId2: 'gdavg' }),
        row('gdsum', 'SUMM', { target: 0, refId1: 'gd', refId2: 'pr' }),
        row('flatrow', 'OPLT', { target: 5, refId: 'gdflat' }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
    ];
}

// The ellipsometric rows, in a list of their own: where a reflection amplitude vanishes a row
// has no value.
function ellipsometryRows() {
    return [
        row('psi', 'PSI', { lambdaStart: 550, lambdaEnd: 550, aoi: 45, target: 30 }),
        row('psinormal', 'PSI', { lambdaStart: 600, lambdaEnd: 600, aoi: 0, target: 45, weight: 2 }),
        row('psi70', 'PSI', { lambdaStart: 480, lambdaEnd: 480, aoi: 70, target: 20, measurementSide: 'front' }),
        row('del', 'DEL', { lambdaStart: 550, lambdaEnd: 550, aoi: 45, target: 100, deltaConvention: 'azzam' }),
        row('delreversed', 'DEL', { lambdaStart: 520, lambdaEnd: 520, aoi: 60, target: 250, deltaConvention: 'reversed' }),
        row('delwrap', 'DEL', { lambdaStart: 580, lambdaEnd: 580, aoi: 50, target: 355, deltaConvention: 'azzam' }),
        row('tanpsi', 'TANPSI', { lambdaStart: 550, lambdaEnd: 550, aoi: 55, target: 0.5 }),
        row('cosdel', 'COSDEL', { lambdaStart: 560, lambdaEnd: 560, aoi: 65, target: 0.2, weight: 3 }),
        row('psidiff', 'DIFF', { target: 0, refId1: 'psi', refId2: 'psi70' }),
        row('delsum', 'SUMM', { target: 0, refId1: 'del', refId2: 'psi' }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),
    ];
}

// The colour rows, in a list of their own: they are read over 380 to 780 nm, and a design whose
// materials stop short of it has no value for them.
function colorRows() {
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
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),    ];
}

// The colour rows that search a locus, in lists of their own: a colour has a dominant wavelength or
// a complementary one and not both, and CCT and Duv have none far from the Planckian locus, so a row
// of a kind a design's colour does not have is an error.
function colorLocusRows() {
    const band = { lambdaStart: 380, lambdaEnd: 780 };
    return {
        dominant: [
        row('tdom', 'TCOL', { ...band, color: 'dominant', illuminant: 'D65', observer: '2', target: 560 }),
        row('rdom', 'RCOL', { ...band, color: 'dominant', illuminant: 'D50', observer: '10', target: 480, aoi: 20 }),
        row('tpur', 'TCOL', { ...band, color: 'purity', illuminant: 'D65', observer: '2', target: 0.1 }),
        row('rpur', 'RCOL', { ...band, color: 'purity', illuminant: 'A', observer: '2', target: 0.2, pol: 's', aoi: 30 }),
        row('domdiff', 'DIFF', { target: 0, refId1: 'tdom', refId2: 'rdom' }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),        ],
        complementary: [
        row('rcomp0', 'RCOL', { ...band, color: 'complementary', illuminant: 'D65', observer: '2', target: 520 }),
        row('rcomp', 'RCOL', { ...band, color: 'complementary', illuminant: 'E', observer: '10', target: 500, aoi: 15 }),
        row('rpurc', 'RCOL', { ...band, color: 'purity', illuminant: 'D65', observer: '2', target: 0.3, aoi: 15 }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),        ],
        cct: [
        row('tcct', 'TCOL', { ...band, color: 'CCT', illuminant: 'D65', observer: '2', target: 6500 }),
        row('rcct', 'RCOL', { ...band, color: 'CCT', illuminant: 'A', observer: '10', target: 3000, aoi: 20 }),
        row('tduv', 'TCOL', { ...band, color: 'Duv', illuminant: 'D65', observer: '2', target: 0.005 }),
        row('rduv', 'RCOL', { ...band, color: 'Duv', illuminant: 'D50', observer: '2', target: -0.01, pol: 'p', aoi: 40 }),
        row('tav', 'TAV', { lambdaStart: 450, lambdaEnd: 650, target: 0.9 }),        ],
    };
}

// The rows of every list that stand for the same grid whatever the design.
function gridRows() {
    return [
        row('g-tav', 'TAV', { lambdaStart: 400, lambdaEnd: 700 }),
        row('g-tav-odd', 'TAV', { lambdaStart: 400, lambdaEnd: 701 }),
        row('g-tav-back', 'RAV', { lambdaStart: 700, lambdaEnd: 696 }),
        row('g-tav-own', 'TAV', { lambdaStart: 400, lambdaEnd: 410, bandPoints: 7 }),
        row('g-tav-step', 'TAV', { lambdaStart: 400, lambdaEnd: 410, flag: -5 }),
        row('g-tav-flag', 'TAV', { lambdaStart: 400, lambdaEnd: 402, flag: 1 }),
        row('g-tgt', 'TGT', { lambdaStart: 400, lambdaEnd: 700 }),
        row('g-tgt-ramp', 'RGT', { lambdaStart: 400, lambdaEnd: 410, rampPoints: 5 }),
        row('g-tmn', 'TMN', { lambdaStart: 400, lambdaEnd: 700 }),
        row('g-tmx', 'TMX', { lambdaStart: 400, lambdaEnd: 410, flag: 2 }),
        row('g-rmx', 'RMX', { lambdaStart: 400, lambdaEnd: 700 }),
        row('g-mxwt', 'MXWT', { lambdaStart: 700, lambdaEnd: 400 }),
        row('g-mnwr', 'MNWR', { lambdaStart: 400, lambdaEnd: 700, bandPoints: 40 }),
        row('g-t', 'T', { lambdaStart: 633 }),
        row('g-opgt', 'OPGT', { lambdaStart: 450, lambdaEnd: 650, baseType: 'TAV' }),
        row('g-cons', 'CONS', {}),
    ].map(r => (r.id === 'g-opgt' ? (delete r.refId, r) : r));
}

function record(rows, design, ctx, fringe) {
    const used = fringe ? withFringeSampleCounts(rows, ctx) : rows;
    const computed = evaluateOperands(used, ctx);
    const errors = operandEvaluationErrors(computed);
    const mf = calcMF(used, computed);
    const out = {
        fringe,
        values: Array.from(computed, value => (value == null ? null : num(value))),
        errors: used.map((_, i) => !!errors[i]),
        extremumLambdas: used.map((_, i) => num(operandExtremumLambdas(computed)[i] ?? null)),
        bandLevels: used.map((_, i) => num(operandBandLevels(computed)[i] ?? null)),
        mf: num(mf),
        omf: num(calcOMF(used, computed)),
        denominator: num(mfWeightDenominator(used, computed)),
        scales: used.map(residualScaleIn(used)),
        shares: operandContributions(used, computed).map(s => (s == null ? null : num(s))),
    };
    if (fringe) out.counts = used.map(op => [op.bandPoints ?? null, op.rampPoints ?? null]);
    return out;
}

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));
// The rows that read a wavelength are left out of the second list: those are found to about a
// millionth of a nanometre, which limits how closely a merit that holds one can agree.
const WAVELENGTH_ROWS = ['mxwt', 'mnwt', 'mxwr', 'mnwr', 'mxwa', 'mnwas', 'wavemath', 'mixed'];
const lists = {
    good: goodRows(),
    plain: goodRows().filter(r => !WAVELENGTH_ROWS.includes(r.id)),
    errors: errorRows(),
    phase: phaseRows(),
    ellipsometry: ellipsometryRows(),
    color: colorRows(),
    ...colorLocusRows(),
};
const designs = [];
for (const name of Object.keys(manifest.fixtures)) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-merit-'));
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
        const ctx = buildEvalContext(design, designMaterialLookup(design));
        const own = Array.isArray(design.meritOperands) ? design.meritOperands : [];
        const runs = [];
        for (const [list, rows] of [['own', own], ['good', lists.good], ['plain', lists.plain], ['errors', lists.errors], ['phase', lists.phase], ['ellipsometry', lists.ellipsometry], ['color', lists.color], ['dominant', lists.dominant], ['complementary', lists.complementary], ['cct', lists.cct]]) {
            if (!rows.length) continue;
            for (const fringe of [false, true]) {
                const run = { list, ...record(rows, design, ctx, fringe) };
                if (list === 'own') run.rows = rows;
                runs.push(run);
            }
        }
        designs.push({ name, surfaceMode: design.surfaceMode ?? 'front_only', runs });
        const good = runs.find(r => r.list === 'good' && !r.fringe);
        console.log(`  ${name}: ${runs.length} runs, good list MF ${good.mf?.toFixed(6)} OMF ${good.omf?.toFixed(6)}`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const grids = gridRows().map(op => ({ row: op, lambdas: operandSampleLambdas(op) }));
const text = JSON.stringify({
    source: `Written by tools/reference/merit.mjs from TFStudio ${jsVersion}. evaluateOperands, calcMF, calcOMF, ` +
        'mfWeightDenominator, residualScaleIn, operandContributions and withFringeSampleCounts on each design of the ' +
        'corpus, with the rows of the design and two lists of rows made here (good and errors).',
    lists,
    grids,
    designs,
}) + '\n';
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${designs.length} designs`);
