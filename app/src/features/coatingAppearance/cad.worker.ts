import createImporter from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { CadImportError, packCadModel, stepTessellation, type CadWorkerResult } from './cadModel';

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
    try {
        const [occt, bytes] = await Promise.all([
            createImporter({ locateFile: () => wasmUrl }),
            file.arrayBuffer(),
        ]);
        const result = occt.ReadStepFile(new Uint8Array(bytes), stepTessellation);
        const model = packCadModel(file.name, result);
        self.postMessage({ model } satisfies CadWorkerResult, {
            transfer: [model.positions.buffer, model.normals.buffer, model.indices.buffer],
        });
    } catch (error) {
        self.postMessage({ error: error instanceof CadImportError ? error.code : 'importFailed' } satisfies CadWorkerResult);
    }
};
