import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { createAppearancePicker, renderAppearance } from './renderer.js';
import { CadSelectionOverlay } from './cadSelectionOverlay.js';

vi.mock('./opticsHook.js', () => ({ useAppearanceOptics: vi.fn(() => ({ optics: null, busy: true, error: null })) }));
vi.mock('./cadSelectionOverlay.js', () => ({ CadSelectionOverlay: vi.fn(() => null) }));
vi.mock('./useEnvironment.js', () => ({ useEnvironment: vi.fn(() => ({ image: null, error: false, pending: false })) }));
vi.mock('./cad.js', async original => ({ ...await original<typeof import('./cad.js')>(), importStep: vi.fn() }));
vi.mock('./renderer.js', async original => ({ ...await original<typeof import('./renderer.js')>(),
    createAppearancePicker: vi.fn(), renderAppearance: vi.fn() }));

const sample = makeDefaultDesign('Mirror', 'appearance-test');
const designs = { [sample.id]: sample };
const changeDesign = vi.fn();
const w = en.coatingAppearance;
function mount(copyId = 'appearance-copy', active = sample) {
    const available = { ...designs, [active.id]: active };
    return render(<WindowCopyProvider copyId={copyId}><DesignProvider activeDesignId={active.id} designs={available}
        getDesignState={() => ({ activeDesignId: active.id, designs: available })} onDesignChange={changeDesign}>
        <CoatingAppearance c={getPalette()} t={en}/>
    </DesignProvider></WindowCopyProvider>);
}
const click = (name: string) => fireEvent.click(screen.queryByRole('tab', { name }) ?? screen.getByRole('button', { name }));
const select = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const pickSpectrum = vi.fn();
async function openIlluminant(fileName: string, text: string, action = w.importIlluminant) {
    pickSpectrum.mockResolvedValueOnce({ success: true, fileName, text });
    click(action);
    return within(await screen.findByRole('dialog', { name: w.illuminantEditor }));
}
function editCell(from: string, to: string) {
    const dialog = within(screen.getByRole('dialog', { name: w.illuminantEditor }));
    fireEvent.doubleClick(dialog.getByText(from, { selector: 'td' }));
    const input = dialog.getByDisplayValue(from);
    fireEvent.change(input, { target: { value: to } });
    fireEvent.keyDown(input, { key: 'Enter' });
}
function cad(name: string): CadModel {
    return { name, positions: new Float64Array(), normals: new Float32Array(), indices: new Uint32Array(),
        bounds: { min: [0, 0, 0], max: [10, 11, 12] }, faces: [
            { id: '0:0', number: 1, start: 0, count: 3, partName: 'Plate' },
            { id: '0:1', number: 2, start: 3, count: 3, partName: 'Plate' },
            { id: '1:0', number: 1, start: 6, count: 3, partName: 'Open CASCADE STEP translator 7.7 1' },
        ] };
}
function upload(filename: string) {
    fireEvent.change(screen.getByLabelText(w.importStep), { target: { files: [new File([''], filename)] } });
}

describe('Coating Appearance window', () => {
    beforeAll(() => {
        if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; };
    });

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('electronAPI', { spectrumPickFile: pickSpectrum.mockReset() });
        vi.clearAllMocks();
    });
    afterEach(() => {
        cleanup();
        releaseWindowCopy('appearance-copy');
        releaseWindowCopy('appearance-alternate-copy');
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('keeps the settings gear on the toggle when the panel closes', () => {
        mount();
        const button = screen.getByRole('button', { name: w.settings, pressed: true });
        expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
        fireEvent.click(button);
        expect(screen.queryByRole('complementary', { name: w.settings })).toBeNull();
        expect(screen.getByRole('button', { name: w.settings, pressed: false }).querySelector('svg')).toBeTruthy();
    });

    it('explains how to load a matching engine when a flat plate response is incompatible', async () => {
        await vi.mocked(useAppearanceOptics).withImplementation(
            () => ({ optics: null, busy: false, error: PLATE_ENGINE_MISMATCH }), async () => {
                mount();
                expect((await screen.findByRole('alert')).textContent).toBe(w.plateEngineMismatch);
            });
    });

    it('traces a ground rear face as bare and restores the flat-plate shortcut for a polished rear', () => {
        mount();
        click(w.coatings);
        const request = () => vi.mocked(useAppearanceOptics).mock.lastCall!;
        expect(request()[4]?.plateThicknessMm).toBeDefined();
        select(w.rearFace, 'ground');
        expect(screen.getByRole('option', { name: w.groundGlass, selected: true })).toBeTruthy();
        expect(request()[0].backLayers).toEqual([]);
        expect(request()[4]?.plateThicknessMm).toBeUndefined();
        select(w.rearFace, 'bare');
        expect(request()[4]?.plateThicknessMm).toBeDefined();
    });

    it('changes the rim finish independently of the polished front and rear on a plate and lens', () => {
        mount();
        click(w.coatings);
        const face = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).value;
        expect(face(w.rim)).toBe('bare');
        select(w.rim, 'front');
        expect(face(w.rim)).toBe('front');
        click(w.substrate);
        select(w.shape, 'custom');
        click(w.coatings);
        expect(face(w.rim)).toBe('front');
        select(w.rim, 'ground');
        expect(face(w.rim)).toBe('ground');
        select(w.rim, 'bare');
        expect([face(w.frontFace), face(w.rearFace), face(w.rim)]).toEqual(['front', 'back', 'bare']);
    });

    it('blackens the rear face while retaining the glass and front coating, then restores the rear stack', () => {
        const frontLayers = [{ material: 'MgF2', thickness: 100 }];
        const backLayers = [{ material: 'SiO2', thickness: 80 }];
        mount('appearance-copy', { ...sample, frontLayers, backLayers, surfaceMode: 'both_independent' });
        click(w.coatings);
        select(w.rearFace, 'blackened');
        expect(screen.getByRole('option', { name: w.blackenedFace, selected: true })).toBeTruthy();
        const request = () => vi.mocked(useAppearanceOptics).mock.lastCall!;
        expect(request()[0]).toMatchObject({ substrate: sample.substrate, frontLayers, backLayers: [] });
        expect(request()[4]?.body).toBe('transparent');
        select(w.rearFace, 'back');
        expect(request()[0].backLayers).toEqual(backLayers);
        expect(changeDesign).not.toHaveBeenCalled();
    });

    it('keeps a ground rim independent of plate reflections and imported STEP faces', async () => {
        vi.mocked(importStep).mockResolvedValueOnce(cad('plate.step'));
        mount();
        click(w.coatings);
        select(w.rim, 'ground');
        expect(vi.mocked(useAppearanceOptics).mock.lastCall![4]?.plateThicknessMm).toBeDefined();
        click(w.substrate);
        upload('plate.step');
        await screen.findByRole('listbox', { name: w.stepFaces });
        expect(screen.queryByLabelText(w.rim)).toBeNull();
        expect(screen.getByLabelText<HTMLSelectElement>(w.faceCoating(1)).value).toBe('bare');
        click(w.substrate);
        select(w.shape, 'flat');
        click(w.coatings);
        expect(screen.getByLabelText<HTMLSelectElement>(w.rim).value).toBe('ground');
    });

    it('keeps one editable light spectrum with the Appearance copy and design', async () => {
        const first = mount();
        click(w.lighting);
        expect(screen.getByText(w.illuminantFormatHelp)).toBeTruthy();
        await openIlluminant('lamp.csv', 'wavelength (µm);SPD\n0,38;11\n0,502;15\n0,78;22');
        expect(screen.queryByRole('option', { name: 'lamp.csv' })).toBeNull();
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.[1]).toBe('LED-B3');
        editCell('15', '16');
        click(en.curveEditor.apply);
        await screen.findByRole('option', { name: 'lamp.csv', selected: true });
        select(w.observer, '10');
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.slice(1, 3)).toEqual([
            expect.objectContaining({ name: 'lamp.csv', power: expect.arrayContaining([.5, 1]),
                table: expect.objectContaining({ rows: [[.38, 11], [.502, 16], [.78, 22]] }) }), '10',
        ]);
        select(w.source, 'FL11');
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.slice(1, 3)).toEqual(['FL11', '10']);
        select(w.source, 'file:lamp.csv');
        first.unmount();
        const reopened = mount();
        expect(screen.getByRole('option', { name: 'lamp.csv', selected: true })).toBeTruthy();
        click(w.editIlluminant);
        editCell('16', '19');
        click(en.curveEditor.apply);
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.[1]).toMatchObject({
            name: 'lamp.csv', table: { rows: [[.38, 11], [.502, 19], [.78, 22]] },
        });
        reopened.unmount();
        const otherCopy = mount('appearance-alternate-copy');
        click(w.lighting);
        expect(screen.queryByRole('option', { name: 'lamp.csv' })).toBeNull();
        otherCopy.unmount();
        mount('appearance-copy', makeDefaultDesign('Other design', 'appearance-other'));
        click(w.lighting);
        expect(screen.queryByRole('option', { name: 'lamp.csv' })).toBeNull();
    });

    it('does not save edits or replace the lamp attachment until Apply', async () => {
        mount();
        click(w.lighting);
        const cancel = () => fireEvent.click(screen.getByText(en.curveEditor.cancel, { selector: 'button' }));
        await openIlluminant('first.csv', '380,12\n780,34');
        cancel();
        expect(screen.queryByRole('button', { name: w.editIlluminant })).toBeNull();
        await openIlluminant('first.csv', '380,12\n780,34');
        click(en.curveEditor.apply);
        const original = vi.mocked(useAppearanceOptics).mock.lastCall?.[1];
        click(w.editIlluminant);
        editCell('12', '24');
        cancel();
        await openIlluminant('another.tsv', '380\t20\n780\t10', w.replaceIlluminant);
        cancel();
        expect(vi.mocked(useAppearanceOptics).mock.lastCall?.[1]).toBe(original);
        click(w.editIlluminant);
        expect(screen.getByText('12', { selector: 'td' })).toBeTruthy();
        cancel();
        await openIlluminant('another.tsv', '380\t20\n780\t10', w.replaceIlluminant);
        click(en.curveEditor.apply);
        expect(screen.getByRole('option', { name: 'another.tsv', selected: true })).toBeTruthy();
        expect(screen.queryByRole('option', { name: 'first.csv' })).toBeNull();
        expect(changeDesign).not.toHaveBeenCalled();
    });

    it('keeps an invalid lamp file open for correction and supports loading another file in the editor', async () => {
        mount();
        click(w.lighting);
        const dialog = await openIlluminant('first.csv', '380,12\n780,-3');
        click(en.curveEditor.apply);
        expect(dialog.getByRole('alert').textContent).toBe(w.illuminantFilePower);
        editCell('-3', '4');
        expect(dialog.queryByRole('alert')).toBeNull();
        pickSpectrum.mockResolvedValueOnce({ success: true, fileName: 'new.dat', text: '380 7\n780 18' });
        click(en.curveEditor.importFile);
        await dialog.findByText('18', { selector: 'td' });
        click(en.curveEditor.apply);
        expect(screen.getByRole('option', { name: 'new.dat', selected: true })).toBeTruthy();
        expect(changeDesign).not.toHaveBeenCalled();
    });

    it('retains the lamp attachment if the file chooser is canceled or the file is unreadable', async () => {
        mount();
        click(w.lighting);
        await openIlluminant('first.csv', '380,12\n780,34');
        click(en.curveEditor.apply);
        pickSpectrum.mockResolvedValueOnce({ success: false, canceled: true });
        click(w.replaceIlluminant);
        await waitFor(() => expect(screen.queryByText(w.illuminantLoading)).toBeNull());
        expect(screen.queryByRole('alert')).toBeNull();
        pickSpectrum.mockResolvedValueOnce({ success: true, fileName: 'blank.txt', text: 'no values' });
        click(w.replaceIlluminant);
        expect((await screen.findByRole('alert')).textContent).toBe(w.illuminantFileFormat);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByRole('option', { name: 'first.csv', selected: true })).toBeTruthy();
    });

    it('preserves the displayed light source and scene when a replacement spectrum is invalid', async () => {
        const table = { reflection: new Float32Array(273), transmission: new Float32Array(273) };
        const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
        const optics = { front: face, back: face, bare: face, extra: [] };
        await vi.mocked(useAppearanceOptics).withImplementation(() => ({ optics, busy: false, error: null }), async () => {
            mount();
            click(w.lighting);
            const canvas = screen.getByLabelText<HTMLCanvasElement>(w.preview, { selector: 'canvas' });
            expect(canvas.style.visibility).toBe('visible');
            await openIlluminant('partial.csv', '450,1\n700,2');
            click(en.curveEditor.apply);
            expect((await screen.findByRole('alert')).textContent).toBe(w.illuminantFileRange);
            expect(canvas.style.visibility).toBe('visible');
            expect((screen.getByLabelText(w.source) as HTMLSelectElement).value).toBe('LED-B3');
            expect(screen.queryByRole('option', { name: 'partial.csv' })).toBeNull();
            fireEvent.click(screen.getByText(en.curveEditor.cancel, { selector: 'button' }));
            select(w.source, 'D50');
            expect(screen.queryByRole('alert')).toBeNull();
            expect(canvas.style.visibility).toBe('visible');
            expect(vi.mocked(useAppearanceOptics).mock.lastCall?.[1]).toBe('D50');
        });
    });

    it('leaves initial optical progress to the window title', () => {
        mount();
        expect(screen.queryByText(en.analysisEvaluation.computing)).toBeNull();
    });

    it('keeps the rendered sample visible while the optical response updates', async () => {
        const table = { reflection: new Float32Array(273), transmission: new Float32Array(273) };
        const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
        const optics = { front: face, back: face, bare: face, extra: [] };
        await vi.mocked(useAppearanceOptics).withImplementation((_design, light) =>
            light === 'D50' ? { optics: null, busy: true, error: null } : { optics, busy: false, error: null }, async () => {
            mount();
            click(w.lighting);
            const canvas = screen.getByLabelText<HTMLCanvasElement>(w.preview, { selector: 'canvas' });
            expect(canvas.style.visibility).toBe('visible');
            select(w.source, 'D50');
            expect(canvas.style.visibility).toBe('visible');
            expect(screen.queryByText(en.analysisEvaluation.computing)).toBeNull();
        });
    });

    it('keeps the panorama and room colors when switching surrounds', async () => {
        mount();
        click(w.lighting);
        select(w.surround, 'panorama');
        const uploadPanorama = (name: string, resolution: string) => {
            const header = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n${resolution}\n`);
            const bytes = new Uint8Array(header.length + 8);
            bytes.set(header);
            const file = new File([bytes], name);
            Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
            fireEvent.change(screen.getByLabelText(w.choosePanorama), { target: { files: [file] } });
        };
        uploadPanorama('sky.hdr', '-Y 1 +X 2');
        await screen.findByText('sky.hdr');
        uploadPanorama('bad.hdr', '-Y 1 +X 3');
        expect((await screen.findByRole('alert')).textContent).toBe(w.panoramaAspect);
        expect(screen.getByText('sky.hdr')).toBeTruthy();
        expect(screen.getByLabelText(w.chooseImage)).toBeTruthy();

        select(w.surround, 'customRoom');
        select(w.walls, '#aa3300');
        select(w.floor, '#00ff88');
        select(w.ceiling, '#aa55aa');
        select(w.surround, 'panorama');
        expect(screen.getByText('sky.hdr')).toBeTruthy();
        click(w.clearPanorama);
        expect(screen.queryByText('sky.hdr')).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();

        select(w.surround, 'customRoom');
        expect(screen.getByLabelText<HTMLInputElement>(w.walls).value).toBe('#aa3300');
        expect(screen.getByLabelText<HTMLInputElement>(w.floor).value).toBe('#00ff88');
        expect(screen.getByLabelText<HTMLInputElement>(w.ceiling).value).toBe('#aa55aa');
    });

    it('opens the editable custom room and restores the last custom pose after trying presets', () => {
        const first = mount();
        click(w.lighting);
        const setup = () => screen.getByLabelText<HTMLSelectElement>(w.sceneSetup);
        expect(setup().value).toBe('softbox');
        expect(screen.getByLabelText<HTMLSelectElement>(w.surround).value).toBe('softbox');
        expect(screen.getByLabelText<HTMLInputElement>(w.lampIntensity).value).toBe('0');
        expect(screen.getByRole<HTMLOptionElement>('option', { name: w.customSetup }).disabled).toBe(false);
        select(w.sceneSetup, 'custom');
        expect(setup().value).toBe('custom');
        expect(screen.getByLabelText<HTMLSelectElement>(w.surround).value).toBe('customRoom');
        select(w.walls, '#aa4433');
        fireEvent.change(screen.getByLabelText(w.lampElevation), { target: { value: '59' } });
        fireEvent.blur(screen.getByLabelText(w.lampElevation));
        select(w.sceneSetup, 'overhead');
        expect(screen.getByLabelText<HTMLInputElement>(w.lampElevation).value).toBe('80');
        expect(screen.queryByLabelText(w.walls)).toBeNull();
        select(w.sceneSetup, 'studio');
        first.unmount();
        mount();
        select(w.sceneSetup, 'custom');
        expect(setup().value).toBe('custom');
        expect(screen.getByLabelText<HTMLInputElement>(w.walls).value).toBe('#aa4433');
        expect(screen.getByLabelText<HTMLInputElement>(w.lampElevation).value).toBe('59');
    });

    it('can display a lower resolution when the selected HDR map fails to load', async () => {
        const image = { width: 2, height: 1, data: new Uint32Array(2) };
        await vi.mocked(useEnvironment).withImplementation(() => ({ image, error: true, pending: false }), async () => {
            mount();
            expect(screen.getByText(w.environmentReduced).getAttribute('role')).toBe('status');
            expect(screen.queryByRole('alert')).toBeNull();
        });
    });

    it('keeps precise higher asphere terms through collapse, shape changes and dock remount', () => {
        const first = mount();
        select(w.shape, 'asphere');
        const terms = (name: string) => within(screen.getByRole('group', { name }));
        const toggle = (name: string) => fireEvent.click(terms(name).getByText(w.higherAsphereTerms));
        const a20 = (name: string) => terms(name).getByLabelText<HTMLInputElement>('A₂₀');
        const enter = (field: HTMLInputElement, text: string) => {
            fireEvent.change(field, { target: { value: text } });
            fireEvent.keyDown(field, { key: 'Enter' });
        };
        toggle(w.frontFace);
        expect(a20(w.frontFace).closest('details')?.open).toBe(true);
        expect(document.getElementById(a20(w.frontFace).getAttribute('aria-describedby')!)?.textContent).toBe('(mm⁻¹⁹)');
        enter(a20(w.frontFace), '-2,123456789012345e-28');
        toggle(w.frontFace);
        toggle(w.rearFace);
        enter(a20(w.rearFace), '3.2e-30');
        select(w.shape, 'custom');
        expect(terms(w.frontFace).queryByLabelText('A₂₀')).toBeNull();
        select(w.shape, 'asphere');
        toggle(w.frontFace);
        expect(a20(w.frontFace).value).toBe('-2.123456789012345e-28');
        first.unmount();
        mount();
        toggle(w.rearFace);
        expect(a20(w.rearFace).value).toBe('3.2e-30');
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
        click(w.rendering);
        expect(Number((screen.getByLabelText(w.cameraRoll) as HTMLInputElement).value)).not.toBe(0);
        click(w.resetView);
        expect((screen.getByLabelText(w.cameraRoll) as HTMLInputElement).value).toBe('0');
        click(w.lighting);
        expect((screen.getByLabelText(w.sceneSetup) as HTMLSelectElement).value).toBe('custom');
        click(w.substrate);
        await waitFor(() => expect(screen.getByLabelText(w.thickness)).toBeTruthy());
    });

    it('aligns the camera to the tilted sample without changing zoom, tilt or rotation lock', () => {
        mount();
        click(w.lighting);
        select(w.sceneSetup, 'overhead');
        click('X');
        click(w.rendering);
        const value = (name: string) => Number(screen.getByLabelText<HTMLInputElement>(name).value);
        fireEvent.keyDown(screen.getByLabelText(w.preview, { selector: 'canvas' }), { key: '+' });
        const zoom = value(w.zoom);
        click(w.frontView);
        expect(value(w.viewPitch)).toBe(60);
        click(w.rearView);
        expect(value(w.viewPitch)).toBe(-60);
        expect(value(w.cameraRoll)).toBe(0);
        click(w.edgeView);
        expect(value(w.viewYaw)).toBe(90);
        expect(value(w.viewPitch)).toBe(0);
        expect(value(w.cameraRoll)).toBe(-60);
        expect(value(w.zoom)).toBe(zoom);
        expect(screen.getByRole('button', { name: 'X' }).getAttribute('aria-pressed')).toBe('true');
        click(w.substrate);
        expect(value(w.sampleTilt)).toBe(60);
    });

    it('moves focus and the selected inspector panel together with the arrow keys', () => {
        mount();
        const tab = (name: string) => screen.getByRole('tab', { name });
        tab(w.substrate).focus();
        fireEvent.keyDown(tab(w.substrate), { key: 'End' });
        expect(document.activeElement).toBe(tab(w.rendering));
        expect(screen.getByRole('tabpanel', { name: w.rendering }).contains(screen.getByLabelText(w.cameraRoll))).toBe(true);
        fireEvent.keyDown(tab(w.rendering), { key: 'ArrowRight' });
        expect(document.activeElement).toBe(tab(w.substrate));
        expect(tab(w.substrate).getAttribute('aria-selected')).toBe('true');
    });

    it('sets one exterior for the entire part, independently in each window and without editing the design', async () => {
        const source = { ...sample, incidentMedium: 'EVA', exitMedium: 'BK7' };
        const original = JSON.stringify(source);
        const media = () => {
            const [part] = vi.mocked(useAppearanceOptics).mock.lastCall!;
            return [part.incidentMedium, part.exitMedium];
        };
        const air = ['Air', 'Air'], water = ['builtin:H2O', 'builtin:H2O'];
        const view = mount('appearance-copy', source);
        expect(media()).toEqual(air);
        click(w.exterior + ' Air');
        fireEvent.change(screen.getByPlaceholderText(en.materialPicker.searchPlaceholder), { target: { value: 'water' } });
        fireEvent.click(await screen.findByText('H2O (Water)'));
        expect(media()).toEqual(water);
        select(w.shape, 'base');
        expect(media()).toEqual(water);
        click(w.coatings);
        select(w.rim, 'front');
        expect(vi.mocked(useAppearanceOptics).mock.lastCall![3]?.[0]?.incidentMedium).toBe(water[0]);
        click(w.substrate);
        vi.mocked(importStep).mockResolvedValueOnce(cad('glass.step'));
        upload('glass.step');
        await screen.findByRole('listbox', { name: w.stepFaces });
        expect(media()).toEqual(water);
        click(w.substrate);
        expect(screen.getByRole('button', { name: w.exterior + ' H2O (Water)' })).toBeTruthy();
        view.unmount();
        const other = mount('appearance-alternate-copy', source);
        expect(media()).toEqual(air);
        other.unmount();
        mount('appearance-copy', source);
        expect(media()).toEqual(water);
        expect(JSON.stringify(source)).toBe(original);
        expect(changeDesign).not.toHaveBeenCalled();
    });

    it('uses the material picker for finite solids and the ideal absorber without changing the design', async () => {
        mount();
        expect(screen.queryByText('Body model')).toBeNull();
        const opticsArgs = () => vi.mocked(useAppearanceOptics).mock.lastCall!;
        expect(opticsArgs()[0].substrate?.material).toBe('BK7');
        fireEvent.click(screen.getByText(/BK7/));
        click(w.metals);
        expect(screen.queryByText(/Germanium/)).toBeNull();
        fireEvent.click(await screen.findByText(/Au \(Gold\)/i));
        expect(opticsArgs()[0].substrate?.material).toMatch(/(?:^|:)Au$/);
        expect(opticsArgs()[4]?.body).toBe('transparent');
        fireEvent.click(screen.getByText(/Au \(Gold\)/));
        click(w.polymers);
        expect(screen.getByText(/EVA \(/)).toBeTruthy();
        fireEvent.click(await screen.findByText(/PMMA \(Acrylic\)/));
        expect(opticsArgs()[0].substrate?.material).toBe('builtin:PMMA');
        fireEvent.click(screen.getByText(/PMMA \(Acrylic\)/));
        fireEvent.change(screen.getByPlaceholderText(en.materialPicker.searchPlaceholder), { target: { value: 'black' } });
        fireEvent.click(await screen.findByText(w.black));
        expect(opticsArgs()[4]?.body).toBe('black');
        expect(opticsArgs()[0].substrate?.material).toBe('BK7');
        expect(screen.getByText(w.blackHint)).toBeTruthy();
        click(w.useDesignMaterial);
        expect(opticsArgs()[0].substrate?.material).toBe('BK7');
        expect(opticsArgs()[4]?.body).toBe('transparent');
        expect(sample.substrate.material).toBe('BK7');
    });

    it('shows each STEP assignment and edits one face at a time through the coating picker', async () => {
        const fileName = 'Laser-line filter with a long design name.tfs';
        vi.stubGlobal('electronAPI', { importTfs: async () => ({ success: true, fileName, design: sample }) });
        vi.mocked(importStep).mockResolvedValueOnce(cad('faces.step'));
        mount();
        upload('faces.step');
        const list = within(await screen.findByRole('listbox', { name: w.stepFaces }));
        const rows = () => list.getAllByRole('option');
        expect(rows().map(row => row.textContent)).toEqual([
            `Face 1 · Plate${w.bare}`, `Face 2 · Plate${w.bare}`, `Face 3${w.bare}`,
        ]);
        select(w.faceCoating(1), 'ground');
        fireEvent.click(rows()[1]!);
        select(w.faceCoating(2), 'designs');
        const chooser = within(screen.getByRole('dialog'));
        fireEvent.click(chooser.getByRole('button', { name: en.coatingChooser.openTfs }));
        await chooser.findByRole('button', { name: fileName });
        fireEvent.click(chooser.getByRole('button', { name: en.coatingLibrary.sideBack }));
        fireEvent.click(chooser.getByRole('button', { name: en.coatingLibrary.apply }));
        const externalCoating = `${fileName} · ${w.rearFace}`;
        expect(rows().map(row => row.textContent)).toEqual([
            `Face 1 · Plate${w.groundGlass}`, `Face 2 · Plate${externalCoating}`, `Face 3${w.bare}`,
        ]);
        expect(within(rows()[1]!).getByTitle(externalCoating)).toBeTruthy();
        fireEvent.click(rows()[0]!);
        expect(screen.getByLabelText<HTMLSelectElement>(w.faceCoating(1)).value).toBe('ground');
    });

    it('bulk assigns mixed faces by checkbox, range and Select all, and preserves assignments on clear or cancel', async () => {
        vi.mocked(importStep).mockResolvedValueOnce(cad('faces.step'));
        const fileName = 'Batch mirror.tfs';
        vi.stubGlobal('electronAPI', { importTfs: async () => ({ success: true, fileName, design: sample }) });
        mount();
        upload('faces.step');
        const list = await screen.findByRole('listbox', { name: w.stepFaces });
        const rows = within(list).getAllByRole('option');
        const count = () => within(list).queryAllByRole('option', { selected: true }).length;
        const picker = (n: number) => screen.getByLabelText<HTMLSelectElement>(w.facesCoating(n));
        select(w.faceCoating(1), 'ground');
        fireEvent.click(rows[2]!.querySelector('.appearance-face-check')!);
        expect(count()).toBe(2);
        expect(picker(2).selectedOptions[0]!.text).toBe(w.mixedCoatings);
        select(w.facesCoating(2), 'designs');
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.riiDatabase.cancel }));
        expect(picker(2).value).toBe('');
        select(w.facesCoating(2), 'designs');
        const chooser = within(screen.getByRole('dialog'));
        fireEvent.click(chooser.getByRole('button', { name: en.coatingChooser.openTfs }));
        await chooser.findByRole('button', { name: fileName });
        fireEvent.click(chooser.getByRole('button', { name: en.coatingLibrary.apply }));
        expect(rows[0]!.textContent).toContain(fileName);
        expect(rows[1]!.textContent).toContain(w.bare);
        expect(rows[2]!.textContent).toContain(fileName);
        expect(picker(2).value).not.toBe('');

        fireEvent.click(rows[0]!);
        fireEvent.click(rows[2]!, { shiftKey: true });
        expect(count()).toBe(3);
        fireEvent.keyDown(list, { key: 'ArrowUp', shiftKey: true });
        expect(count()).toBe(2);
        click(w.allFaces);
        select(w.facesCoating(3), 'ground');
        click(w.clearFaces);
        expect(count()).toBe(0);
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(rows.every(row => row.textContent?.includes(w.groundGlass))).toBe(true);
    });

    it('synchronizes the STEP overlay, including deselection, without restarting the optical render', async () => {
        const table = { reflection: new Float32Array(273), transmission: new Float32Array(273) };
        const face = { outsideIor: 1, substrateIor: 1.5, outside: table, inside: table };
        const optics = { front: face, back: face, bare: face, extra: [] };
        const model = cad('faces.step');
        vi.mocked(importStep).mockResolvedValueOnce(model);
        vi.mocked(createAppearancePicker).mockReturnValue(() => ({
            faceId: '1:0', angleDeg: 0, point: [4, 5, 6], normal: [1, 0, 0],
        }));
        vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300));
        await vi.mocked(useAppearanceOptics).withImplementation(() => ({ optics, busy: false, error: null }), async () => {
            mount();
            upload('faces.step');
            const list = await screen.findByRole('listbox', { name: w.stepFaces });
            const rows = within(list).getAllByRole('option');
            const selectedInPreview = () => Array.from(vi.mocked(CadSelectionOverlay).mock.lastCall![0].selected);
            expect(selectedInPreview()).toEqual(['0:0']);
            // The face list can mount before the effect that draws the imported part.
            await waitFor(() => expect(vi.mocked(renderAppearance).mock.lastCall?.[1].cad).toBe(model));
            const draws = vi.mocked(renderAppearance).mock.calls.length;
            fireEvent.click(rows[1]!);
            expect(document.activeElement).toBe(list);
            expect(selectedInPreview()).toEqual(['0:1']);
            fireEvent.click(rows[2]!, { ctrlKey: true });
            expect(selectedInPreview()).toEqual(['0:1', '1:0']);
            fireEvent.keyDown(list, { key: 'Home' });
            expect(rows[0]!.getAttribute('aria-selected')).toBe('true');
            expect(selectedInPreview()).toEqual(['0:0']);

            const scroll = vi.fn();
            rows[2]!.scrollIntoView = scroll;
            const canvas = screen.getByLabelText<HTMLCanvasElement>(w.preview, { selector: 'canvas' });
            canvas.setPointerCapture = vi.fn();
            const point = { pointerId: 1, isPrimary: true, button: 0, clientX: 200, clientY: 150 };
            fireEvent.pointerDown(canvas, point);
            fireEvent.pointerUp(canvas, point);
            expect(rows[2]!.getAttribute('aria-selected')).toBe('true');
            expect(list.getAttribute('aria-activedescendant')).toBe(rows[2]!.id);
            expect(scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
            expect(document.activeElement).toBe(canvas);
            expect(selectedInPreview()).toEqual(['1:0']);
            expect(screen.getByRole<HTMLButtonElement>('button', { name: w.normalToFace }).disabled).toBe(false);
            fireEvent.pointerDown(canvas, point);
            fireEvent.pointerUp(canvas, point);
            expect(scroll).toHaveBeenCalledTimes(2);
            expect(selectedInPreview()).toEqual([]);
            expect(screen.queryByLabelText(w.faceCoating(3))).toBeNull();
            fireEvent.keyDown(list, { key: ' ' });

            const highlight = screen.getByRole<HTMLInputElement>('checkbox', { name: w.highlightFace });
            expect(highlight.checked).toBe(true);
            fireEvent.click(highlight);
            expect(selectedInPreview()).toEqual([]);
            expect(rows[2]!.getAttribute('aria-selected')).toBe('true');
            fireEvent.click(highlight);
            expect(selectedInPreview()).toEqual(['1:0']);
            click(w.substrate);
            expect(selectedInPreview()).toEqual([]);
            expect(vi.mocked(renderAppearance).mock.calls.length).toBe(draws);
        });
    });

    it('aligns the view to the selected STEP face without changing the selection', async () => {
        const model = cad('mount.step');
        model.positions = new Float64Array([5, 0, 0, 5, 10, 0, 5, 0, 10]);
        model.indices = new Uint32Array([0, 1, 2, 0, 2, 1, 0, 0, 0]);
        vi.mocked(importStep).mockResolvedValueOnce(model);
        mount();
        upload('mount.step');
        const list = await screen.findByRole('listbox', { name: w.stepFaces });
        const normal = screen.getByRole<HTMLButtonElement>('button', { name: w.normalToFace });
        click(w.allFaces);
        expect(normal.disabled).toBe(true);
        click(w.clearFaces);
        expect(normal.disabled).toBe(true);
        const second = within(list).getAllByRole('option')[1]!;
        fireEvent.click(second);
        expect(normal.disabled).toBe(false);
        fireEvent.click(normal);
        expect(second.getAttribute('aria-selected')).toBe('true');
        click(w.rendering);
        expect(Number(screen.getByLabelText<HTMLInputElement>(w.viewYaw).value)).toBe(-90);
    });

    it('names the camera sides by model axis only while viewing a STEP part', async () => {
        vi.mocked(importStep).mockResolvedValueOnce(cad('prism.step'));
        mount();
        upload('prism.step');
        await screen.findByRole('listbox', { name: w.stepFaces });
        expect(screen.queryByRole('button', { name: w.frontView })).toBeNull();
        click(w.rendering);
        for (const [label, yaw] of [['+Z', 0], ['−Z', 180], ['+X', 90]] as const) {
            const button = screen.getByRole('button', { name: label });
            expect(button.title).toBe(w.stepViewFrom(label));
            fireEvent.click(button);
            expect(Math.abs(Number(screen.getByLabelText<HTMLInputElement>(w.viewYaw).value))).toBe(yaw);
        }
        click(w.substrate);
        select(w.shape, 'flat');
        for (const name of [w.frontView, w.rearView, w.edgeView]) expect(screen.getByRole('button', { name })).toBeTruthy();
        expect(screen.queryByRole('button', { name: '+Z' })).toBeNull();
    });

    it('retains the current STEP model on failure and clears its face assignments on replacement', async () => {
        vi.mocked(importStep).mockResolvedValueOnce(cad('first.step'))
            .mockRejectedValueOnce(new CadImportError('invalidStep')).mockResolvedValueOnce(cad('second.stp'));
        mount();
        upload('first.step');
        await screen.findByRole('listbox', { name: w.stepFaces });
        select(w.faceCoating(1), 'front');
        expect(screen.getByLabelText<HTMLSelectElement>(w.faceCoating(1)).value).toBe('front');
        click(w.substrate);
        upload('bad.stp');
        await screen.findByText(w.invalidStep);
        expect((screen.getByLabelText(w.shape) as HTMLSelectElement).selectedOptions[0]?.text).toBe('first.step');
        upload('second.stp');
        await screen.findByRole('listbox', { name: w.stepFaces });
        expect(screen.getByLabelText<HTMLSelectElement>(w.faceCoating(1)).value).toBe('bare');
        click(w.substrate);
        expect((screen.getByLabelText(w.shape) as HTMLSelectElement).selectedOptions[0]?.text).toBe('second.stp');
    });
});
