import { invoke } from '@tauri-apps/api/core';
import { importStep } from '../../src/features/coatingAppearance/cad.ts';
import { loadAppearanceEnvironment } from '../../src/features/coatingAppearance/environmentMaps.ts';
import { NoVisibleDataError } from '../../src/features/coatingAppearance/optics.ts';
import { renderOptions } from '../../src/features/coatingAppearance/headless/options.ts';
import { listAppearanceCoatings, prepareRender, renderPixels } from '../../src/features/coatingAppearance/headless/scene.ts';
import { pngBase64 } from '../../src/features/coatingAppearance/headless/png.ts';

async function loadStep(path) {
    const bytes = await invoke('appearance_step');
    return importStep(new File([bytes], path.split(/[\\/]/).pop()));
}

async function render({ listCoatings, design, options }) {
    if (listCoatings) return listAppearanceCoatings();
    const spec = renderOptions(options, design.substrate?.thickness);
    const cad = spec.stepPath ? await loadStep(spec.stepPath) : undefined;
    const { payload, scene } = prepareRender(design, spec, options.assignments, cad);
    const spectra = await invoke('appearance_spectra', { payload });
    const { width, height, settings: { quality, surround } } = spec;
    const environment = surround === 'dark' ? undefined : await loadAppearanceEnvironment(surround, quality);
    const pixels = renderPixels(scene(spectra, environment), width, height);
    return { width, height, quality, backend: 'cpu', pngBase64: await pngBase64(pixels) };
}

export async function serve() {
    try {
        for (;;) {
            const reply = await render(await invoke('appearance_request'));
            await invoke('appearance_reply', { reply });
        }
    } catch (error) {
        if (error instanceof NoVisibleDataError) throw new Error('No common visible data for ' + error.materials + '.');
        throw error;
    }
}
