// Bundle the same TypeScript sampler the window uses for the private Node runtime.
// The native host supplies the user's materials and evaluates opticalSpectra.
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'src/features/coatingAppearance');
const target = join(root, 'src-tauri/script-runtime/staged/appearance');
const occt = createRequire(import.meta.url).resolve('occt-import-js');
await mkdir(target, { recursive: true });
await build({
    root, configFile: false, publicDir: false, logLevel: 'warn',
    build: {
        ssr: join(source, 'headless/renderer.ts'), target: 'node24', outDir: target, emptyOutDir: false,
        minify: true,
        rolldownOptions: { output: { format: 'cjs', entryFileNames: 'renderer.cjs', codeSplitting: false } },
    },
});
await copyFile(occt, join(target, 'occt.cjs'));
await copyFile(join(dirname(occt), 'occt-import-js.wasm'), join(target, 'occt-import-js.wasm'));
const maps = join(source, 'environments');
for (const name of await readdir(maps)) {
    if (name.endsWith('.rgb9e5')) await copyFile(join(maps, name), join(target, name));
}
