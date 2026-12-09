import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { DesignProvider } from '../../state/DesignContext.js';
import { WindowCopyProvider, releaseWindowCopy } from '../../components/windows/windowSession.js';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';
import { CoatingAppearance } from './CoatingAppearance.js';
import { CadImportError, importStep, type CadModel } from './cad.js';
import { useAppearanceOptics } from './opticsHook.js';
import { PLATE_ENGINE_MISMATCH } from './optics.js';
import { useEnvironment } from './useEnvironment.js';

vi.mock('./opticsHook.js', () => ({ useAppearanceOptics: vi.fn(() => ({ optics: null, busy: true, error: null })) }));
vi.mock('./useEnvironment.js', () => ({ useEnvironment: vi.fn(() => ({ image: null, error: false })) }));
vi.mock('./cad.js', async original => ({ ...await original<typeof import('./cad.js')>(), importStep: vi.fn() }));

const sample = makeDefaultDesign('Mirror', 'appearance-test');
const designs = { [sample.id]: sample };
const w = en.coatingAppearance;
const mount = () => render(
    <WindowCopyProvider copyId="appearance-copy"><DesignProvider activeDesignId={sample.id} designs={designs}
        getDesignState={() => ({ activeDesignId: sample.id, designs })} onDesignChange={() => {}}>
        <CoatingAppearance c={getPalette()} t={en}/>
    </DesignProvider></WindowCopyProvider>
);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const select = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
function cad(name: string): CadModel {
    return { name, positions: new Float64Array(), normals: new Float32Array(), indices: new Uint32Array(),
        bounds: { min: [0, 0, 0], max: [10, 11, 12] }, faces: [
            { id: '0:0', number: 1, start: 0, count: 3, partName: 'Plate' },
            { id: '0:1', number: 2, start: 3, count: 3, partName: 'Plate' },
        ] };
}
function upload(filename: string) {
    fireEvent.change(screen.getByLabelText(w.importStep), { target: { files: [new File([''], filename)] } });
}

describe('Coating Appearance window', () => {
    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.clearAllMocks();
    });
    afterEach(() => {
        cleanup();
        releaseWindowCopy('appearance-copy');
        vi.unstubAllGlobals();
    });

    it('explains how to load a matching engine when a flat plate response is incompatible', async () => {
        await vi.mocked(useAppearanceOptics).withImplementation(
            () => ({ optics: null, busy: false, error: PLATE_ENGINE_MISMATCH }), async () => {
                mount();
                expect((await screen.findByRole('alert')).textContent).toBe(w.plateEngineMismatch);
            });
    });

    it('can display a lower resolution when the selected HDR map fails to load', async () => {
        const image = { width: 2, height: 1, data: new Uint32Array(2) };
        await vi.mocked(useEnvironment).withImplementation(() => ({ image, error: true }), async () => {
            mount();
            expect(screen.getByRole('status').textContent).toBe(w.environmentReduced);
            expect(screen.queryByRole('alert')).toBeNull();
        });
    });

    it('keeps the selected geometry, source, observer and reflection view when its dock remounts', async () => {
        const first = mount();
        select(w.shape, 'custom');
        expect(screen.getByLabelText(w.frontRadius)).toBeTruthy();
        click(w.reflectionOnly);
        click(w.lighting);
        select(w.observer, '10');
        select(w.source, 'A');
        select(w.sceneSetup, 'overhead');
        expect((screen.getByLabelText(w.sceneSetup) as HTMLSelectElement).value).toBe('overhead');
        expect((screen.getByLabelText(w.lampElevation) as HTMLInputElement).value).toBe('80');
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.slice(1, 3)).toEqual(['A', '10']);
        click('Z');
        fireEvent.keyDown(screen.getByLabelText(w.preview, { selector: 'canvas' }), { key: 'ArrowRight' });
        click(w.rendering);
        select(w.quality, 'high');
        select(w.engine, 'cpu');
        first.unmount();
        mount();
        expect((screen.getByLabelText(w.quality) as HTMLSelectElement).value).toBe('high');
        expect((screen.getByLabelText(w.engine) as HTMLSelectElement).value).toBe('cpu');
        expect(screen.getByRole('button', { name: 'Z' }).getAttribute('aria-pressed')).toBe('true');
        click(w.lighting);
        expect((screen.getByLabelText(w.observer) as HTMLSelectElement).value).toBe('10');
        expect(screen.getByRole('button', { name: w.reflectionOnly }).getAttribute('aria-pressed')).toBe('true');
        click(w.substrate);
        expect((screen.getByLabelText(w.shape) as HTMLSelectElement).value).toBe('custom');
        expect((screen.getByLabelText(w.sampleTilt) as HTMLInputElement).value).toBe('60');
        expect(Number((screen.getByLabelText(w.cameraRoll) as HTMLInputElement).value)).not.toBe(0);
        click(w.resetView);
        expect((screen.getByLabelText(w.cameraRoll) as HTMLInputElement).value).toBe('0');
        click(w.lighting);
        expect((screen.getByLabelText(w.sceneSetup) as HTMLSelectElement).value).toBe('custom');
        click(w.substrate);
        await waitFor(() => expect(screen.getByLabelText(w.thickness)).toBeTruthy());
    });

    it('previews gold and an ideal absorber without changing the saved substrate', async () => {
        mount();
        select(w.body, 'opaque');
        fireEvent.click(screen.getByText(/BK7/));
        fireEvent.change(screen.getByPlaceholderText(en.materialPicker.searchPlaceholder), { target: { value: 'gold' } });
        fireEvent.click(await screen.findByText(/Au \(Gold\)/i));
        const opticsArgs = () => vi.mocked(useAppearanceOptics).mock.lastCall!;
        expect(opticsArgs()[0].substrate?.material).toMatch(/(?:^|:)Au$/);
        expect(opticsArgs()[4]?.body).toBe('opaque');
        select(w.body, 'black');
        expect(opticsArgs()[4]?.body).toBe('black');
        expect(screen.getByText(w.blackHint)).toBeTruthy();
        select(w.body, 'transparent');
        click(w.useDesignMaterial);
        expect(opticsArgs()[0].substrate?.material).toBe('BK7');
        expect(sample.substrate.material).toBe('BK7');
    });

    it('retains the current STEP model on failure and clears its face assignments on replacement', async () => {
        vi.mocked(importStep).mockResolvedValueOnce(cad('first.step'))
            .mockRejectedValueOnce(new CadImportError('invalidStep')).mockResolvedValueOnce(cad('second.stp'));
        mount();
        upload('first.step');
        await screen.findByLabelText(w.cadFace);
        select(w.coating, 'front');
        expect((screen.getByLabelText(w.coating) as HTMLSelectElement).value).toBe('front');
        click(w.substrate);
        upload('bad.stp');
        await screen.findByText(w.invalidStep);
        expect((screen.getByLabelText(w.shape) as HTMLSelectElement).selectedOptions[0]?.text).toBe('first.step');
        upload('second.stp');
        await screen.findByLabelText(w.cadFace);
        expect((screen.getByLabelText(w.coating) as HTMLSelectElement).value).toBe('bare');
        click(w.substrate);
        expect((screen.getByLabelText(w.shape) as HTMLSelectElement).selectedOptions[0]?.text).toBe('second.stp');
    });
});
