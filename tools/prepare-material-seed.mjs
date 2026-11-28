import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const legacy = '7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9';
const database = 'e6d15e364f70de1cad8a96a20f75689f2fba8b21';
const output = process.argv[2] && resolve(process.argv[2]);
if (!output) throw new Error('Pass the output folder for the materials seed');
const catalogs = ['agf/schott2025.AGF', 'library/library_coatings.catalog.json', 'library/library_substrates.catalog.json'];
const expected = [...catalogs, 'rii-db.zip', 'rii-db.manifest.json'];

function git(cwd, args, options = {}) {
    return execFileSync('git', args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...options });
}
function hasCommit(cwd, commit) {
    try {
        git(cwd, ['cat-file', '-e', commit + '^{commit}'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}
function fetchCommit(dir, remote, commit) {
    mkdirSync(dir, { recursive: true });
    git(dir, ['init', '--quiet']);
    git(dir, ['fetch', '--quiet', '--depth=1', '--no-tags', remote, commit], { stdio: 'inherit' });
}
function write(dir, file, data) {
    const dest = join(dir, file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
}
function ready(dir) {
    try {
        return expected.every(file => {
            const stat = statSync(join(dir, file));
            return stat.isFile() && stat.size > 0;
        });
    } catch {
        return false;
    }
}
function copyLegacyFiles(stage) {
    const source = hasCommit(root, legacy) ? root : join(stage, 'legacy');
    if (!hasCommit(source, legacy)) fetchCommit(source, 'https://github.com/aai2k/TFStudio.git', legacy);
    const files = [...catalogs.map(file => 'build/seed/' + file), 'tools/gen_material_seed.mjs', 'tools/zip-writer.mjs'];
    for (const file of files) {
        const target = file === 'build/seed/agf/schott2025.AGF' ? 'materials/schott2025.AGF' : file;
        write(stage, target, git(source, ['show', legacy + ':' + file]));
    }
}
function prepareRii(stage) {
    const dir = join(stage, 'refractiveindex-db');
    fetchCommit(dir, 'https://github.com/polyanskiy/refractiveindex.info-database.git', database);
    git(dir, ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'checkout', '--quiet', '--detach', database]);
    return { dir: join(dir, 'database'), date: git(dir, ['show', '-s', '--format=%cs', database]).toString().trim() };
}
function prepare() {
    const cache = dirname(output);
    mkdirSync(cache, { recursive: true });
    const staging = mkdtempSync(join(cache, '.preparing-'));
    try {
        copyLegacyFiles(staging);
        const rii = prepareRii(staging);
        execFileSync(process.execPath, [join(staging, 'tools/gen_material_seed.mjs'), rii.date],
            { cwd: staging, windowsHide: true, stdio: 'inherit', env: { ...process.env, TFS_RII_SOURCE: rii.dir } });
        const generated = join(staging, 'build', 'seed');
        if (!ready(generated)) throw new Error('The materials seed generator did not produce all five files');
        try {
            renameSync(generated, output);
        } catch (error) {
            if (!ready(output)) throw error;
        }
    } finally {
        if (dirname(staging) === cache) rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    }
}

if (!ready(output)) prepare();
