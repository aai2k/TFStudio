import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const json = name => JSON.parse(read(name));
const cargo = read('Cargo.toml')
    .split(/^\[workspace\.package\]\s*$/m)[1]
    ?.split(/^\[/m)[0];
const version = cargo?.match(/^version = "([^"]+)"$/m)?.[1];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
    throw new Error('Expected a release version in Cargo.toml');
}

for (const directory of ['app', 'app/demo', 'docs-site', 'tools/locale-editor']) {
    const manifest = json(`${directory}/package.json`);
    const locked = json(`${directory}/package-lock.json`);
    if ([manifest.version, locked.version, locked.packages[''].version].some(value => value !== version)) {
        throw new Error(`${directory}: expected version ${version} in the manifest and lockfile`);
    }
}
if (json('app/src-tauri/tauri.conf.json').version !== version) {
    throw new Error(`Tauri version must match Cargo.toml (${version})`);
}
if (process.env.GITHUB_REF_TYPE === 'tag' && ![version, `v${version}`].includes(process.env.GITHUB_REF_NAME)) {
    throw new Error(`Expected release tag ${version}, found ${process.env.GITHUB_REF_NAME}`);
}
console.log(version);
