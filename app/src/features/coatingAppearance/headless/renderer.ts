import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import type { SavedDesign } from '../../../utils/io/newDesign.js';
import { packCadModel, stepTessellation } from '../cadModel.js';
import { decodeEnvironment } from '../environmentMaps.js';
import { NoVisibleDataError, type AppearanceSpectrum } from '../optics.js';
import { renderOptions } from './options.js';
import { encodePng } from './png.js';
import { listAppearanceCoatings, prepareRender, renderPixels } from './scene.js';

async function loadStep(path: string) {
    if (!(await stat(path)).isFile()) throw new Error('stepPath must be a regular file.');
    const importer: typeof import('occt-import-js').default = createRequire(__filename)('./occt.cjs');
    const occt = await importer({ locateFile: () => join(__dirname, 'occt-import-js.wasm') });
    const data = await readFile(path);
    return packCadModel(basename(path), occt.ReadStepFile(data, stepTessellation));
}

async function environment({ surround, quality }: ReturnType<typeof renderOptions>['settings']) {
    if (surround === 'dark') return;
    const file = join(__dirname, `${surround}-${quality}.rgb9e5`);
    return decodeEnvironment(gunzipSync(await readFile(file)), quality, surround);
}

function reply(value: unknown) {
    process.stdout.write(JSON.stringify(value) + '\n');
}

interface Request {
    listCoatings?: boolean;
    design: SavedDesign;
    options: Record<string, unknown>;
}

async function run() {
    // stdout is a two-message pipe to the parent. Diagnostics must stay off it.
    console.log = console.error;
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
    const lines = input[Symbol.asyncIterator]();
    async function read() {
        const line = await lines.next();
        if (line.done) throw new Error('The optical calculation stopped before the image was ready.');
        return JSON.parse(line.value);
    }
    try {
        const { listCoatings, design, options }: Request = await read();
        if (listCoatings) return reply(listAppearanceCoatings());
        const spec = renderOptions(options, design.substrate?.thickness);
        const cad = spec.stepPath ? await loadStep(spec.stepPath) : undefined;
        const { payload, scene } = prepareRender(design, spec, options.assignments, cad);
        reply({ payload });
        const spectra: AppearanceSpectrum[] = await read();
        const view = scene(spectra, await environment(spec.settings));
        const pixels = renderPixels(view, spec.width, spec.height);
        reply({ width: spec.width, height: spec.height, quality: spec.settings.quality,
            backend: 'cpu', pngBase64: encodePng(pixels).toString('base64') });
    } finally {
        input.close();
    }
}

run().catch(error => {
    const message = error instanceof NoVisibleDataError ? `No common visible data for ${error.materials}.`
        : error instanceof Error ? error.message : String(error);
    reply({ error: message });
});
