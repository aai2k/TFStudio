// Records what the JavaScript TFStudio's Material Dispersion window computes for a bulk slab of
// each built-in material and of the materials of three fixture designs, into
// crates/tf-optics/tests/data/material_dispersion.json. The Rust tests read that file, so they
// run without the JavaScript app.
//
//   node tools/reference/material_dispersion.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this repository,
// or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only read.
//
// For each material, over 350 to 1000 nm and at two thicknesses (1 mm, and 0.5 um so that an
// absorbing one has values): materialDispersionSpectrum (utils/materials/
// materialDispersionSpectrum.js), with its grid in full and its values at the knots, the ends and
// every 50th point. A value that is not a number in JavaScript is written as null.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const OUT = join(REPO, 'crates', 'tf-optics', 'tests', 'data', 'material_dispersion.json');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation } = await load('tests/_designCorpusApp.mjs');
const { withHerpinRecords, designMaterialLookup } = await load('src/utils/materials/designMaterials.js');
const { LAYER_MATERIALS, getMaterial } = await load('src/utils/materials/materialDatabase.js');
const { materialDispersionSpectrum } = await load('src/utils/materials/materialDispersionSpectrum.js');

const num = value => (Number.isFinite(value) ? value : null);
const START = 350;
const END = 1000;
const THICKNESSES_MM = [1, 0.0005];

function record(source, id, material) {
    const spectra = [];
    let wavelengths;
    for (const thicknessMm of THICKNESSES_MM) {
        const s = materialDispersionSpectrum(material, START, END, thicknessMm);
        wavelengths = s.lambda;
        const at = new Set([0, s.lambda.length - 1, ...s.knotSamples.map(k => k.index)]);
        for (let i = 0; i < s.lambda.length; i += 50) at.add(i);
        const indices = [...at].sort((a, b) => a - b);
        spectra.push({
            thickness_mm: thicknessMm,
            indices,
            values: indices.map((i) => {
                const v = s.values[i];
                return {
                    valid: v.valid, reason_code: v.reasonCode ?? null, outside_range: !!v.outsideRange,
                    phase_rad: num(v.phaseRad), gd_fs: num(v.gdFs), gdd_fs2: num(v.gddFs2), tod_fs3: num(v.todFs3),
                    group_index: num(v.groupIndex), model: v.model, phase_model: v.phaseModel,
                    phase_continuous_order: v.phaseContinuousOrder,
                    log10_internal_transmission: num(v.log10InternalTransmission),
                    maximum_thickness_mm: num(v.maximumThicknessMm),
                };
            }),
            knots: s.knotSamples.map(k => ({
                index: k.index, wavelength_nm: k.wavelengthNm,
                gd_fs: k.gd.map(num), gdd_fs2: k.gdd.map(num), tod_fs3: k.tod.map(num), cdc_fs_per_nm: k.cdc.map(num),
            })),
            invalid: s.invalid.length,
            model: s.model, phase_model: s.phaseModel, phase_continuous_order: s.phaseContinuousOrder,
        });
    }
    // The grid does not depend on the thickness.
    return { source, id, name: material.name || material.id || '', wavelengths_nm: wavelengths, spectra };
}

const materials = [];
for (const id of LAYER_MATERIALS.concat(['Air'])) {
    materials.push(record('builtin', `builtin:${id}`, getMaterial(id)));
    console.log(`  builtin ${id}`);
}

for (const name of ['dispersion-fit-active', 'linear-interp-table', 'rii-formula-materials']) {
    const dir = join(FIXTURES, name);
    const file = readdirSync(dir).find(f => f.endsWith('.tfs'));
    const root = mkdtempSync(join(tmpdir(), 'tfs-matdisp-'));
    try {
        const app = installation(root);
        const folder = join(app.projectsDir, 'Corpus');
        mkdirSync(folder);
        copyFileSync(join(dir, file), join(folder, file));
        const started = await app.start();
        const design = withHerpinRecords(started.store[Object.keys(started.store)[0]]);
        const resolve = designMaterialLookup(design);
        const ids = new Set([design.incidentMedium, design.substrate?.material, design.exitMedium,
            ...(design.frontLayers || []).map(l => l.material), ...(design.backLayers || []).map(l => l.material)]);
        for (const id of [...ids].filter(Boolean)) {
            try { materials.push(record(name, id, resolve(id))); console.log(`  ${name} ${id}`); }
            catch (error) { console.log(`  ${name} ${id}: ${error.message}`); }
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({
    source: `Written by tools/reference/material_dispersion.mjs from TFStudio ${jsVersion}. ` +
        'materialDispersionSpectrum (utils/materials/materialDispersionSpectrum.js) of each material over ' +
        `${START} to ${END} nm, values at \`indices\` of \`wavelengths_nm\`. GD in fs, GDD in fs^2, TOD in fs^3, CDC in fs/nm.`,
    start_nm: START, end_nm: END, materials,
}) + '\n';
writeFileSync(OUT, text, 'utf8');
console.log(`${relative(REPO, OUT)}  ${(text.length / 1024).toFixed(0)} KB, ${materials.length} materials`);
