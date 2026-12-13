import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '24.21.0';

async function publishFile(destination, bytes, mode = 0o644) {
    const temporary = `${destination}.${randomUUID()}.tmp`;
    const file = await open(temporary, 'wx', mode);
    try {
        try { await file.writeFile(bytes); }
        finally { await file.close(); }
        await rename(temporary, destination);
    } finally {
        await rm(temporary, { force: true });
    }
}

// Node.js release SHASUMS256.txt, https://nodejs.org/dist/v24.21.0/
const releases = {
    'windows-x86_64': ['win-x64.zip', '158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541'],
    'windows-aarch64': ['win-arm64.zip', '8779b1bde1d39f8d420e3b57aa657b39891af434d3de44a919044cec06785921'],
    'linux-x86_64': ['linux-x64.tar.gz', '6e1db87ef58b8819e5d5402eff1536491b18edd8eb7bee5ef7897876e88dc5ff'],
    'linux-aarch64': ['linux-arm64.tar.gz', '724282c3b43aec998aa9527380465b45d229e021b58035f5f4f63095eabfe5d5'],
    'macos-x86_64': ['darwin-x64.tar.gz', '1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097'],
    'macos-aarch64': ['darwin-arm64.tar.gz', 'bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057'],
};
const os = process.env.TAURI_ENV_PLATFORM || process.platform;
const arch = process.env.TAURI_ENV_ARCH || process.arch;
const platform = ({ win32: 'windows', darwin: 'macos' })[os] || os;
const machine = ({ x64: 'x86_64', arm64: 'aarch64' })[arch] || arch;
const target = `${platform}-${machine}`;
if (!releases[target]) throw new Error(`Node ${VERSION} is not staged for ${target}`);
const [suffix, expected] = releases[target];
const basename = `node-v${VERSION}-${suffix}`;
const root = fileURLToPath(new URL('../src-tauri/script-runtime/staged/', import.meta.url));
const stage = join(root, target);
const windows = platform === 'windows';
const archive = windows ? join(stage, 'node.zip') : join(root, basename);
await mkdir(stage, { recursive: true });

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const cached = await readFile(archive).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
});
if (!cached || digest(cached) !== expected) {
    const reply = await fetch(`https://nodejs.org/dist/v${VERSION}/${basename}`);
    if (!reply.ok) throw new Error(`Node download failed (${reply.status})`);
    const bytes = Buffer.from(await reply.arrayBuffer());
    if (digest(bytes) !== expected) throw new Error(`Checksum mismatch for ${basename}`);
    await publishFile(archive, bytes);
}
if (!windows) {
    const name = basename.slice(0, -'.tar.gz'.length);
    // Read only the named entries and choose their destinations here.
    const extract = member => execFileSync('tar',
        ['-xOf', archive, `${name}/${member}`], { maxBuffer: 160 * 1024 * 1024 });
    const executable = extract('bin/node');
    const license = extract('LICENSE');
    await publishFile(join(stage, 'LICENSE'), license);
    await publishFile(join(stage, 'node'), executable, 0o755);
}
console.log(`Staged Node ${VERSION} for ${target}`);
await import('./stage-appearance.mjs');
