import { useEffect, useRef, useState } from 'react';
import { CadImportError, importStep, type CadModel, type CadErrorCode } from './cad.js';

export interface BackdropPicture {
    name: string;
    pixels: ImageData;
}

async function readPicture(file: File): Promise<BackdropPicture> {
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
        image.src = url;
        await image.decode();
        // The image plane is sampled at viewport resolution.
        const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error();
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return { name: file.name, pixels: context.getImageData(0, 0, canvas.width, canvas.height) };
    } finally {
        URL.revokeObjectURL(url);
    }
}

function useStepFile(onCad: (model: CadModel) => void) {
    const stepRequest = useRef<AbortController | null>(null);
    const [loadingStep, setLoadingStep] = useState(false);
    const [stepError, setStepError] = useState<CadErrorCode | null>(null);
    useEffect(() => () => stepRequest.current?.abort(), []);

    async function loadStep(file: File) {
        stepRequest.current?.abort();
        const controller = new AbortController();
        stepRequest.current = controller;
        setLoadingStep(true);
        setStepError(null);
        try {
            const model = await importStep(file, controller.signal);
            if (!controller.signal.aborted) onCad(model);
        } catch (error) {
            if (!controller.signal.aborted) setStepError(error instanceof CadImportError ? error.code : 'importFailed');
        } finally {
            if (!controller.signal.aborted) setLoadingStep(false);
        }
    }
    return { loadStep, stepError, loadingStep };
}

function usePictureFile(onPicture: (image: BackdropPicture | null) => void) {
    const pictureRequest = useRef(0);
    const [pictureError, setPictureError] = useState(false);
    useEffect(() => () => { pictureRequest.current++; }, []);

    async function loadPicture(file: File) {
        const request = ++pictureRequest.current;
        setPictureError(false);
        try {
            const picture = await readPicture(file);
            if (request === pictureRequest.current) onPicture(picture);
        } catch {
            if (request === pictureRequest.current) setPictureError(true);
        }
    }
    function clearPicture() {
        pictureRequest.current++;
        setPictureError(false);
        onPicture(null);
    }
    return { loadPicture, clearPicture, pictureError };
}

export function useAppearanceFiles(onCad: (model: CadModel) => void, onPicture: (image: BackdropPicture | null) => void) {
    const step = useStepFile(onCad);
    const picture = usePictureFile(onPicture);
    return { ...step, ...picture };
}
