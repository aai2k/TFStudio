import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export async function stagePackages(packages, output) {
    await mkdir(output, { recursive: true });
    const stage = await mkdtemp(join(output, '.building-'));
    const manifest = 'SHA256SUMS.txt';
    try {
        const sums = [];
        for (const [source, name] of packages) {
            const info = await stat(source);
            if (!info.size) throw new Error('Empty package: ' + source);
            const hash = createHash('sha256');
            const input = createReadStream(source);
            input.on('data', chunk => hash.update(chunk));
            // Stream bytes across WSL mounts. A native copy may try to set unsupported file metadata.
            await pipeline(input, createWriteStream(join(stage, name), { mode: info.mode & 0o777 }));
            sums.push(hash.digest('hex') + '  ' + name);
        }
        await writeFile(join(stage, manifest), sums.join('\n') + '\n');
        await rm(join(output, manifest), { force: true });
        for (const [, name] of packages) {
            await rename(join(stage, name), join(output, name));
            console.log(join(output, name));
        }
        await rename(join(stage, manifest), join(output, manifest));
        return join(output, manifest);
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}
