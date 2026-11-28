// Has the JavaScript TFStudio read the design files the Rust app saved, and checks it
// would write each one back as it is.
//
//   node tools/reference/saved_designs.mjs [folder]
//
// The folder defaults to target/saved-designs, which `cargo test -p tf-app` fills: every
// design of the JavaScript corpus, opened in Rust, edited and saved. For each file the
// JavaScript app's own loader (src/main/designFile.js: the checks of a load and its
// fixups) must accept it, and its own writer (serializeDesign) must give the same JSON
// back, so a save from Rust and a save from JavaScript are interchangeable. Nothing is
// written; the exit code is 1 when a file fails.
//
// The JavaScript app is read from ../TFStudio Open-source GH/TFStudio next to this
// repository, or from the folder in the TFSTUDIO_JS_DIR environment variable.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JS_DIR = process.env.TFSTUDIO_JS_DIR ?? resolve(REPO, '..', 'TFStudio Open-source GH', 'TFStudio');
const folder = resolve(process.argv[2] ?? join(REPO, 'target', 'saved-designs'));

const require = createRequire(join(JS_DIR, 'package.json'));
const { readDesignFile, serializeDesign, TFS_VERSION } = require(join(JS_DIR, 'src', 'main', 'designFile.js'));
const fs = require('node:fs');

const files = readdirSync(folder).filter(name => name.endsWith('.tfs')).sort();
if (files.length === 0) throw new Error(`no .tfs files in ${folder}; run cargo test -p tf-app first`);

// The merit rows and specification checks of an old file are corrected by the load (the
// worst-case sampling fields, the sign of DEL rows, the switches of rows in other
// environments); this build passes them through as the file has them, so the JavaScript
// app writes them differently when it saves.
const ROWS_FIXED_ON_LOAD = ['meritOperands', 'qualifiers'];

const failures = [];
const notes = [];
for (const name of files) {
    const path = join(folder, name);
    const text = readFileSync(path, 'utf8');
    const file = JSON.parse(text);
    const { design, error } = readDesignFile(fs, path);
    if (error) {
        failures.push(`${name}: the JavaScript app refuses it: ${error}`);
        continue;
    }
    if (file.tfs_version !== TFS_VERSION) failures.push(`${name}: tfs_version is ${file.tfs_version}, the JavaScript app writes ${TFS_VERSION}`);
    if (Object.keys(file)[0] !== 'tfs_version') failures.push(`${name}: tfs_version is not the first field`);
    const again = JSON.parse(serializeDesign(design));
    if (!isDeepStrictEqual(again, file)) {
        const differing = [...new Set([...Object.keys(file), ...Object.keys(again)])]
            .filter(key => !isDeepStrictEqual(file[key], again[key]));
        const other = differing.filter(key => !ROWS_FIXED_ON_LOAD.includes(key));
        if (other.length > 0) failures.push(`${name}: the JavaScript app would write these fields differently: ${other.join(', ')}`);
        else notes.push(`${name}: rows the JavaScript app corrects on load (${differing.join(', ')})`);
    }
}

for (const note of notes) console.log(note);
for (const failure of failures) console.error(failure);
const bad = new Set(failures.map(failure => failure.split(':')[0])).size;
console.log(`${files.length - bad} of ${files.length} files read by the JavaScript app and written back as they are`
    + (notes.length > 0 ? `, ${notes.length} of them apart from rows it corrects on load.` : '.'));
process.exit(failures.length === 0 ? 0 : 1);
