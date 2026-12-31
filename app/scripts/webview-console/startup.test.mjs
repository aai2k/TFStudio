import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';

test('a cold dev server discovers the console dependencies before the first worker starts', async t => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'tfstudio-vite-'));
    t.after(() => rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }));
    const server = await createServer({ cacheDir, server: { middlewareMode: true, hmr: false, watch: null } });
    try {
        const client = server.environments.client;
        await client.transformRequest('/src/main.ts');
        await client.waitForRequestsIdle();
        const optimizer = client.depsOptimizer;
        await optimizer.scanProcessing;
        const initial = optimizer.metadata.depInfoList.map(dep => dep.id);
        for (const id of ['node-inspect-extracted', 'path-browserify-win32']) {
            assert.ok(initial.includes(id), `Missing ${id} in the initial dependency scan`);
        }
    } finally {
        await server.close();
    }
});
