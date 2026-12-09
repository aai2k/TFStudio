import { CadImportError, type CadModel, type CadWorkerResult } from './cadModel';

export { CadImportError, type CadErrorCode, type CadFace, type CadModel, type CadPoint } from './cadModel';

export function importStep(file: File, signal?: AbortSignal): Promise<CadModel> {
    return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const worker = new Worker(new URL('./cad.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => {
            worker.terminate();
            signal?.removeEventListener('abort', abort);
        };
        const abort = () => {
            dispose();
            reject(signal?.reason);
        };
        const fail = () => {
            dispose();
            reject(new CadImportError('importFailed'));
        };
        signal?.addEventListener('abort', abort, { once: true });
        worker.onerror = fail;
        worker.onmessageerror = fail;
        worker.onmessage = ({ data }: MessageEvent<CadWorkerResult>) => {
            dispose();
            if ('error' in data) reject(new CadImportError(data.error));
            else resolve(data.model);
        };
        try {
            worker.postMessage(file);
        } catch {
            fail();
        }
    });
}
