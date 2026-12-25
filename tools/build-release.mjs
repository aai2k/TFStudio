import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stagePackages } from './stage-release-packages.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const windows = process.platform === 'win32';
const platform = windows ? 'windows' : 'linux';
const triple = windows ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu';
const output = resolve(process.env.TFSTUDIO_PACKAGE_DIR || join(root, 'target/release-packages', platform));
const seed = resolve(process.env.TFSTUDIO_SEED_DIR || join(root, 'target/material-seed/bundled'));
const env = { ...process.env, TFSTUDIO_SEED_DIR: seed, APPIMAGE_EXTRACT_AND_RUN: '1' };
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Start with build-windows.ps1 or build-linux.sh');
function run(command, args, cwd = root, capture = false) {
    return execFileSync(command, args, { cwd, env, windowsHide: true, encoding: 'utf8',
        stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
}
const npmRun = (args, cwd) => run(process.execPath, [npm, ...args], cwd);
const total = windows ? 5 : 6;
let complete = 0;
function stage(label) {
    console.log('\n[' + '#'.repeat(complete) + '-'.repeat(total - complete) + '] ' + complete + '/' + total + '  ' + label);
    complete++;
}

stage('Checking release version and compiler');
const version = run(process.execPath, ['tools/check-release-version.mjs'], root, true).trim();
const host = run('rustc', ['-vV'], root, true).match(/^host: (.+)$/m)?.[1]?.trim();
if (host !== triple) throw new Error('Select the ' + triple + ' Rust toolchain (current host: ' + host + ')');
const targetDir = JSON.parse(run('cargo', ['metadata', '--format-version=1', '--no-deps', '--locked'], root, true)).target_directory;
const names = JSON.parse(readFileSync(join(root, 'packaging/release-files.json'), 'utf8').replaceAll('{version}', version));
stage('Preparing the pinned refractiveindex.info database and material catalogs');
run(process.execPath, ['tools/prepare-material-seed.mjs', seed]);
stage('Installing app and offline manual dependencies');
for (const dir of ['app', 'docs-site']) npmRun(['ci', '--no-audit', '--no-fund'], join(root, dir));

stage('Building the offline manual, desktop app and packages');
if (!windows) {
    env.LINUXDEPLOY_OUTPUT_VERSION = version;
    env.LDAI_UPDATE_INFORMATION = run('bash', ['tools/stage-appimage.sh', '--update-info'], root, true).trim();
}
const targetArgs = windows && !env.CARGO_BUILD_TARGET ? [] : ['--target', triple];
const release = join(targetDir, ...(targetArgs.length ? [triple] : []), 'release');
npmRun(['run', 'tauri', 'build', '--', '--ci', '--no-sign', ...(env.TFSTUDIO_BUILD_VERBOSE ? ['--verbose'] : []), ...targetArgs, '--bundles', windows ? 'nsis' : 'deb,appimage',
    '--config', 'src-tauri/tauri.rehearsal.conf.json',
    ...(windows ? [] : ['--config', '../packaging/linux/appimage.conf.json']), '--', '--locked'], join(root, 'app'));
const packages = windows ? [
    [join(release, 'bundle/nsis', names.windows[0]), names.windows[0]], [join(release, 'TFStudio.exe'), names.windows[1]],
] : [[join(release, 'bundle/deb', names.linux[0].replace('TFStudio', 'tfstudio')), names.linux[0]],
    [join(release, 'bundle/appimage', names.linux[1].replace('TFStudio', 'tfstudio')), names.linux[1]]];
if (!windows) {
    const image = join(release, 'bundle', names.linux[1]);
    run('bash', ['tools/stage-appimage.sh', packages[1][0], image]);
    packages[1][0] = image;
    packages.push([image + '.zsync', names.linux[2]]);
    stage('Building the Flatpak from the Debian package');
    const bundle = join(release, 'bundle', names.flatpak[0]);
    run('bash', ['tools/build-flatpak.sh', packages[0][0], bundle]);
    packages.push([bundle, names.flatpak[0]]);
}
stage('Copying packages and calculating SHA-256');
const manifest = await stagePackages(packages, output);
stage('Ready: ' + manifest);
