// Records how the JavaScript TFStudio resolves the materials of the designs of its fixture
// corpus under the catalogs each one is tested with, into
// crates/tf-design/tests/data/catalog_resolution.json, and copies those catalogs into
// crates/tf-design/tests/data/catalogs/. The Rust tests read them, so they run without the
// JavaScript app.
//
//   node tools/reference/catalogs.mjs
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable. It is only
// read. Each fixture is started under each of its variants the way design_file_corpus.mjs
// starts it: the app over a fresh data folder holding the variant's catalogs, which
// stamps the catalogs that have no stamp. A variant that seeds the bundled catalogs, or
// whose folder holds a raw Zemax .agf file the app turns into a catalog on start, is left
// out: this program reads catalog files only.
//
// For each design, for every material it names or carries: what served it (`status`:
// catalog, embedded, missing or unset; `conflict` when the copy is used although a catalog
// holds the id), its name, and n and k at the wavelengths of the fixture. A number is
// written to 12 significant digits, as design_file_corpus's golden files have them.

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.removeAllListeners('warning');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const FIXTURES = join(JS_DIR, 'tests', 'fixtures', 'designs');
const DATA = join(REPO, 'crates', 'tf-design', 'tests', 'data');

const load = file => import(pathToFileURL(join(JS_DIR, file)).href);
const jsVersion = JSON.parse(readFileSync(join(JS_DIR, 'package.json'), 'utf8')).version;

const { installation, num } = await load('tests/_designCorpusApp.mjs');
const { designMaterialIds, designMaterialName, resolveDesignMaterial, withHerpinRecords } =
    await load('src/utils/materials/designMaterials.js');

const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

function files(dir, prefix = '') {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory()
        ? files(join(dir, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`]));
}

function copyTree(from, to) {
    mkdirSync(to, { recursive: true });
    for (const entry of readdirSync(from, { withFileTypes: true })) {
        const src = join(from, entry.name);
        if (entry.isDirectory()) copyTree(src, join(to, entry.name));
        else copyFileSync(src, join(to, entry.name));
    }
}

function materialValues(design, wavelengths) {
    const ids = [...new Set([...designMaterialIds(design), ...Object.keys(design.materials || {})])].sort();
    const out = {};
    for (const id of ids) {
        const { material, status, conflict } = resolveDesignMaterial(design, id);
        const entry = { status, name: designMaterialName(design, id) };
        if (conflict) entry.conflict = true;
        if (status !== 'missing') {
            entry.nk = wavelengths.map(lambda => {
                const [n, k] = material.getNK(lambda);
                return [lambda, num(n), num(k)];
            });
        }
        out[id] = entry;
    }
    return out;
}

const cases = [];
for (const [name, fixture] of Object.entries(manifest.fixtures)) {
    for (const [label, variant] of Object.entries(fixture.variants)) {
        if (variant.seed) { console.log(`  ${name}/${label}: seeds the bundled catalogs, left out`); continue; }
        const catalogsDir = variant.catalogs ? join(FIXTURES, name, 'catalogs', variant.catalogs) : null;
        if (catalogsDir && files(catalogsDir).some(file => !file.endsWith('.catalog.json'))) {
            console.log(`  ${name}/${label}: holds a raw file the app turns into a catalog, left out`);
            continue;
        }
        const root = mkdtempSync(join(tmpdir(), 'tfs-catalogs-'));
        try {
            const app = installation(root);
            const dir = join(FIXTURES, name);
            const designFile = readdirSync(dir).find(f => f.endsWith('.tfs'));
            const folder = join(app.projectsDir, 'Corpus');
            mkdirSync(folder);
            copyFileSync(join(dir, designFile), join(folder, designFile));
            if (catalogsDir) copyTree(catalogsDir, app.materialsDir);
            const started = await app.start();
            const ids = Object.keys(started.store);
            if (ids.length !== 1) { console.log(`  ${name}/${label}: ${ids.length} designs, left out`); continue; }
            const design = withHerpinRecords(started.store[ids[0]]);
            const record = {
                fixture: name, variant: label,
                catalogs: variant.catalogs ? `${name}/${variant.catalogs}` : null,
                materials: materialValues(design, fixture.nk),
            };
            cases.push(record);
            if (catalogsDir) copyTree(catalogsDir, join(DATA, 'catalogs', name, variant.catalogs));
            const statuses = Object.values(record.materials).map(m => m.conflict ? `${m.status}+conflict` : m.status);
            console.log(`  ${name}/${label}: ${statuses.join(', ')}`);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    }
}

mkdirSync(DATA, { recursive: true });
const path = join(DATA, 'catalog_resolution.json');
const text = JSON.stringify({
    source: `Written by tools/reference/catalogs.mjs from TFStudio ${jsVersion}. resolveDesignMaterial for every ` +
        'material of each fixture design under each of its catalog variants (without the seeded ones), after the app ' +
        'has started over a data folder holding the variant\'s catalogs and stamped the ones with no stamp.',
    cases,
}) + '\n';
writeFileSync(path, text, 'utf8');
console.log(`${relative(REPO, path)}  ${(text.length / 1024).toFixed(0)} KB, ${cases.length} cases`);
