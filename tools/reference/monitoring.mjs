// Reproduce the monitoring simulation reference scenarios from pinned TFStudio.
// Set TFSTUDIO_JS_DIR to a clean 7c9762f checkout with its dependencies installed.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pin = '7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9';
const root = fileURLToPath(new URL('../../', import.meta.url));
const js = process.env.TFSTUDIO_JS_DIR ?? resolve(root, '..', 'TFStudio Open-source GH', 'TFStudio');
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: js, encoding: 'utf8' }).trim();
if (head !== pin) throw new Error(`The reference checkout must be at ${pin}; found ${head}`);
const load = file => import(pathToFileURL(resolve(js, file)).href);
await load('tests/_kernel.mjs');
const { simulateRun, mulberry32 } = await load('src/utils/monitoring/monitoringSim.js');
const { defaultMonoTable, pickMonitoringPlan, simulateRunMono } = await load('src/utils/monitoring/monoSim.js');
const { designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { monoSignalVsThickness } = await load('src/components/windows/simulation/monoWizard/monoSignalModel.js');
const { systemSpectrum } = await load('src/utils/monitoring/depositionSpectrum.js');
const { gauss } = await load('src/utils/monitoring/monitoringSim/rng.js');

const design = {
    id: 'monitoring-reference', name: 'Monitoring reference', referenceWavelength: 550,
    surfaceMode: 'front_only', incidentMedium: 'H2O', exitMedium: 'Air',
    substrate: { material: 'BK7', thickness: 1.2 },
    frontLayers: [['TiO2', 62], ['SiO2', 130], ['MgF2', 0], ['SiO2', 81], ['TiO2', 53]].map(
        ([material, thickness], i) => ({ id: `L${i + 1}`, material, thickness })),
    backLayers: [{ material: 'SiO2', thickness: 85 }],
};
const lookup = designMaterialLookup(design);
const settings = {
    seed: 1514507221, perMaterial: true,
    rates: {
        TiO2: { mean: 1.05, sigma: 0.065, corrTime: 6.5 },
        SiO2: { mean: 0.88, sigma: 0.030, corrTime: 3.5 },
    },
    matDev: {
        TiO2: { reNSyst: 0.002, reNRand: 0.003, imNSyst: 0.001, imNRand: 0.0001, systInh: 0.2 },
        SiO2: { reNSyst: -0.001, reNRand: 0.002, imNSyst: -0.01, imNRand: 0.0001 },
    },
    sig: { randomPct: 0.25, absNoisePct: 0.02, driftPctPer1000s: 0.15 },
    mon: { char: 'R', theta: 24, polarization: 's', chipMaterial: 'SiO2',
        scanIntervalSec: 0.83, confirmScans: 2, lambdaStart: 450, lambdaEnd: 760, nPoints: 17 },
    shutterDelayMeanS: 0.28, shutterDelayRmsS: 0.04,
    excludeLayers: [1], relThkErrByLayer: { 1: 0.27 },
    monTable: [
        { lambda: 570, strategy: 'time', order: 1, sigmaRelPct: 0.23 },
        { lambda: 520, strategy: 'level', order: 1, sigmaRelPct: 0 },
        { lambda: 570, strategy: 'turning', order: 1, sigmaRelPct: 0 },
        { lambda: 565, strategy: 'level', order: 1, sigmaRelPct: 0 },
        { lambda: 585, strategy: 'turning', order: 2, sigmaRelPct: 0 },
    ],
};
const variants = [
    { mode: 'broadband', cfg: { ...settings, sigmaThkAbsNm: 0.015, sigmaThkRelPct: 0.12 } },
    { mode: 'monochromatic', cfg: settings },
    { mode: 'monochromatic', cfg: { ...settings, perMaterial: false, seed: 7,
        mon: { ...settings.mon, char: 'T', theta: 33, polarization: 'p', chipMaterial: 'BK7' } } },
];
const scenarios = variants.map(({ mode, cfg }) => {
    const result = (mode === 'broadband' ? simulateRun : simulateRunMono)(design, lookup, {
        ...cfg, rates: new Map(Object.entries(cfg.rates)), matDev: new Map(Object.entries(cfg.matDev)),
        excludeLayers: new Set(cfg.excludeLayers), rng: mulberry32(cfg.seed), recordTrajectory: true,
    });
    return { mode, settings: cfg, expected: result };
});
const planOptions = { theta: settings.mon.theta, pol: settings.mon.polarization,
    char: settings.mon.char, chipMaterial: settings.mon.chipMaterial };
const ctx = { resolveMat: lookup, incidentMatActive: lookup('Air'),
    subMat: lookup(settings.mon.chipMaterial), subThk: design.substrate.thickness };
const previewMono = monoSignalVsThickness({ layers: design.frontLayers, k: 2, monRow: settings.monTable[3],
    common: { ...planOptions, aoi: planOptions.theta }, ctx,
    noisePct: settings.sig.randomPct, absPct: settings.sig.absNoisePct, nonce: 2 });
const previewBroadband = systemSpectrum({
    evalMode: 'total', frontStored: design.frontLayers.slice(3).map(l => ({ material: lookup(l.material), thickness: l.thickness })),
    backStored: [], quantity: planOptions.char, aoi: planOptions.theta, polarization: planOptions.pol,
    lambdaStart: settings.mon.lambdaStart, lambdaEnd: settings.mon.lambdaEnd,
    lambdaStep: Math.max(0.5, (settings.mon.lambdaEnd - settings.mon.lambdaStart) / 200),
    incidentMat: ctx.incidentMatActive, exitMat: ctx.incidentMatActive, substrateMat: ctx.subMat, substrateThk: ctx.subThk,
});
const rng = mulberry32(9);
const output = {
    reference: pin, design, scenarios,
    plans: [defaultMonoTable(design, lookup, planOptions),
        pickMonitoringPlan({ design, resolveMat: lookup, ...planOptions, lamA: 385, lamB: 715,
            noisePct: settings.sig.randomPct, absNoisePct: settings.sig.absNoisePct })],
    preview: {
        layer: 3, revision: 2, monochromatic: { axis: previewMono.d, measured: previewMono.signal.map(y => y / 100) },
        broadband: { axis: previewBroadband.lambda, nominal: previewBroadband.values,
            measured: previewBroadband.values.map(y => y * (1 + gauss(rng) * (settings.sig.randomPct / 100))) },
    },
};
const file = resolve(root, 'crates/tf-monitor/tests/data/monitoring-scenarios.json');
const serialized = JSON.stringify(output, null, 2) + '\n';
if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== serialized) throw new Error('Monitoring scenarios differ from the pinned reference');
} else {
    writeFileSync(file, serialized);
}
console.log('Monitoring reference scenarios, plans, and previews verified');
