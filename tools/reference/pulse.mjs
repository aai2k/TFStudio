// Records what the JavaScript TFStudio's pulse code computes (createCoatingResponses and
// propagatePulse of utils/physics/pulsePropagation/) for pulses of every shape sent off or
// through designs of its fixture corpus, into crates/tf-optics/tests/data/pulse.json, so the
// Rust tests of tf-optics' `pulse` module run without the JavaScript app.
//
//   node tools/reference/pulse.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository,
// or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read. Each design
// is loaded the way gd_gdd_window.mjs loads it, so the materials are the built-in library and
// the copies the file carries.
//
// A result holds its numbers in full and its arrays at the indices written beside them: the
// time grid, the intensities and the band spectra at about 150 and 60 places spread over the
// whole, and at the peaks. A value that is NaN in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'pulse.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { initWasmForTest, tmmWasmActive } = await load('tests/_wasmInit.mjs');
const { withHerpinRecords, unresolvedMaterials } = await load('src/utils/materials/designMaterials.js');
const { createCoatingResponses, propagatePulse } = await load('src/utils/physics/pulsePropagation.js');
const { pulseFromSettings } = await load('src/components/windows/analysis/pulseAnalysis/pulseModel.js');

if (!await initWasmForTest()) throw new Error('the WASM kernel did not load');

const num = value => (Number.isFinite(value) ? value : null);
const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

const SHAPES = {
    gaussian: { source: 'shape', shape: 'gaussian', duration: 30 },
    sech2: { source: 'shape', shape: 'sech2', duration: 20 },
    superGaussian: { source: 'shape', shape: 'superGaussian', bandwidth: 40, order: 4 },
    table: { source: 'file', shape: 'gaussian' },
};

// [fixture, shape, centre nm, extra settings, request]
const CASES = [
    ['pulse-spectrum', 'gaussian', 800, {}, { side: 'front', target: 'R', polarization: 'avg', thetaDeg: 0, passes: 1 }],
    ['pulse-spectrum', 'table', 800, { gdd: -50 }, { side: 'front', target: 'R', polarization: 's', thetaDeg: 0, passes: 2 }],
    ['pulse-spectrum', 'sech2', 800, { duration: 15 }, { side: 'front', target: 'T', polarization: 'p', thetaDeg: 45, passes: 1 }],
    ['pulse-spectrum', 'superGaussian', 800, { bandwidth: 30, order: 4 }, { side: 'front', target: 'R', polarization: 'avg', thetaDeg: 30, passes: 1 }],
    ['pulse-spectrum', 'gaussian', 800, { duration: 12, gdd: 80, tod: -400 }, { side: 'front', target: 'R', polarization: 'p', thetaDeg: 0, passes: 3 }],
    ['absorbing-substrate-both-sides-total', 'gaussian', 1000, { duration: 50 }, { side: 'whole', target: 'T', polarization: 'avg', thetaDeg: 0, passes: 1 }],
    ['absorbing-substrate-both-sides-total', 'gaussian', 1000, { duration: 60 }, { side: 'whole', target: 'T', polarization: 'p', thetaDeg: 45, passes: 1 }],
    ['library-substrate-and-coatings', 'gaussian', 550, { duration: 25 }, { side: 'back', target: 'T', polarization: 'avg', thetaDeg: 0, passes: 1 }],
    ['library-substrate-and-coatings', 'sech2', 550, { duration: 20 }, { side: 'front', target: 'R', polarization: 's', thetaDeg: 0, passes: 1 }],
    ['back-only-side', 'gaussian', 600, { duration: 20 }, { side: 'back', target: 'R', polarization: 'avg', thetaDeg: 0, passes: 1 }],
    ['builtin-bare-ids-qw-mirror', 'gaussian', 600, { duration: 40, gdd: 100, tod: -2000 }, { side: 'front', target: 'R', polarization: 'avg', thetaDeg: 0, passes: 1 }],
    ['pulse-spectrum', 'gaussian', 800, { duration: 0 }, { side: 'front', target: 'R', polarization: 's', thetaDeg: 0, passes: 1 }],
    ['pulse-spectrum', 'gaussian', 800, { duration: 1.5 }, { side: 'front', target: 'R', polarization: 's', thetaDeg: 0, passes: 1 }],
    ['pulse-spectrum', 'gaussian', 800, { duration: 30 }, { side: 'whole', target: 'T', polarization: 's', thetaDeg: 80, passes: 1 }],
];

// The places an array is read at: spread evenly, the ends and the places of the given peaks.
function placesIn(length, count, peaks = []) {
    const at = new Set([0, length - 1, ...peaks]);
    for (let k = 0; k < count; k++) at.add(Math.round(k * (length - 1) / (count - 1)));
    return [...at].sort((a, b) => a - b);
}

const peakOf = values => values.reduce((best, value, index) => (value > values[best] ? index : best), 0);
const pick = (values, indices) => indices.map(i => num(values[i]));

function metricsOf(metrics) {
    const temporal = pulse => ({
        fwhm_fs: num(pulse.fwhmFs), rms_fs: num(pulse.rmsFs), peak: num(pulse.peak),
        peak_at_fs: num(pulse.peakAtFs), centroid_fs: num(pulse.centroidFs), energy: num(pulse.energy),
    });
    const bandwidth = band => ({
        fwhm_rad_per_fs: num(band.fwhmRadPerFs), fwhm_nm: num(band.fwhmNm), peak_nm: num(band.peakNm),
    });
    return {
        flp: temporal(metrics.flp),
        input: temporal(metrics.input),
        output: temporal(metrics.output),
        input_bandwidth: bandwidth(metrics.input.bandwidth),
        output_bandwidth: bandwidth(metrics.output.bandwidth),
        input_time_bandwidth: num(metrics.input.timeBandwidth),
        output_time_bandwidth: num(metrics.output.timeBandwidth),
        residual_gdd_fs2: num(metrics.output.residual.gddFs2),
        residual_tod_fs3: num(metrics.output.residual.todFs3),
        transform_limited_ratio: num(metrics.output.transformLimitedRatio),
        broadening: num(metrics.broadening),
        peak_ratio: num(metrics.peakRatio),
        peak_vs_flp: num(metrics.peakVsFlp),
        energy_ratio: num(metrics.energyRatio),
        delay_fs: num(metrics.delayFs),
    };
}

function recordResult(result, centre) {
    if (!result.valid) {
        return { valid: false, reason: result.reason, detail: result.detail ?? null };
    }
    const timeAt = placesIn(result.points, 150, [
        peakOf(result.flpIntensity), peakOf(result.inputIntensity), peakOf(result.outputIntensity),
    ]);
    const bandLength = result.band.omega.length;
    const bandAt = placesIn(bandLength, 60);
    const wavelengths = [centre * 0.97, centre, centre * 1.03, result.band.wavelengthNm[0], result.band.wavelengthNm[bandLength - 1]];
    return {
        valid: true,
        converged: result.converged,
        points: result.points,
        time_step_fs: result.timeStepFs,
        carrier_omega: result.carrierOmega,
        reference_delay_fs: result.referenceDelayFs,
        guard_energy: num(result.guardEnergy),
        delay_mismatch_fs: num(result.delayMismatchFs),
        missing_energy: num(result.missingEnergy),
        time_at: timeAt,
        time: pick(result.time, timeAt),
        flp_intensity: pick(result.flpIntensity, timeAt),
        input_intensity: pick(result.inputIntensity, timeAt),
        output_intensity: pick(result.outputIntensity, timeAt),
        band_length: bandLength,
        band_first: result.band.input.first,
        band_at: bandAt,
        band_omega: pick(result.band.omega, bandAt),
        band_wavelength_nm: pick(result.band.wavelengthNm, bandAt),
        band_input_re: pick(result.band.input.re, bandAt),
        band_input_im: pick(result.band.input.im, bandAt),
        band_input_gdd_fs2: pick(result.band.inputGddFs2, bandAt),
        band_outputs: result.band.outputs.map(band => ({
            re: pick(band.re, bandAt), im: pick(band.im, bandAt),
        })),
        band_responses: result.band.responses.map(channel => bandAt.map((i) => {
            const point = channel[i];
            return {
                valid: point.valid, re: num(point.re), im: num(point.im),
                gd_fs: num(point.gdFs), gdd_fs2: num(point.gddFs2), tod_fs3: num(point.todFs3),
            };
        })),
        metrics: metricsOf(result.metrics),
        spectrum_at: wavelengths.map((wavelengthNm) => {
            const point = result.spectrumAt(wavelengthNm);
            return {
                wavelength_nm: wavelengthNm, input: num(point.input), output: num(point.output),
                response_gdd_fs2: num(point.responseGddFs2), input_gdd_fs2: num(point.inputGddFs2),
            };
        }),
    };
}

const designs = new Map();
async function designOf(name) {
    if (designs.has(name)) return designs.get(name);
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-pulse-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const ids = Object.keys(started.store);
        const shown = withHerpinRecords(started.store[ids[0]]);
        if (unresolvedMaterials(shown).length) throw new Error(`${name}: unresolved materials`);
        const design = { ...shown, cone: undefined };
        designs.set(name, design);
        return design;
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const cases = [];
for (const [fixture, shapeName, centre, extra, request] of CASES) {
    const design = await designOf(fixture);
    const settings = {
        centerWavelength: centre, gdd: 0, tod: 0, order: 2, bandwidth: 40, duration: 30,
        ...SHAPES[shapeName], ...extra, spectrum: design.pulseSpectrum ?? null,
    };
    const pulse = pulseFromSettings(settings);
    const started = Date.now();
    const responses = createCoatingResponses(design, request);
    const result = propagatePulse({ pulse, responses, passes: request.passes });
    const entry = {
        fixture, shape: shapeName, pulse, request,
        result: recordResult(result, centre),
    };
    cases.push(entry);
    const state = entry.result.valid
        ? `${entry.result.points} points, converged ${entry.result.converged}, output FWHM ${entry.result.metrics.output.fwhm_fs}`
        : `refused: ${entry.result.reason}`;
    console.log(`  ${fixture} ${shapeName} ${request.side} ${request.target}${request.polarization} ${request.thetaDeg}: ${state} (${Date.now() - started} ms)`);
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/pulse.mjs from TFStudio ${jsVersion}. propagatePulse of utils/physics/pulsePropagation/ ` +
        `on createCoatingResponses of each fixture's design, WASM kernel ${tmmWasmActive()}. Arrays at the indices written ` +
        'beside them. Time in fs, angular frequency in rad/fs, wavelength in nm.',
    cases,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.length} cases`);
