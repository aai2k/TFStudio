import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makeDefaultDesign } from '../../../utils/io/newDesign.js';
import type { CadModel } from '../cadModel.js';
import { appearanceWavelengths } from '../illuminants.js';
import { encodeAppearancePixel } from '../imageSampling.js';
import { createAppearanceSampler, defaultAppearanceSettings } from '../renderer.js';
import { renderOptions } from './options.js';
import { pngBase64 } from './png.js';
import { listAppearanceCoatings, prepareRender, renderPixels } from './scene.js';

describe('headless Appearance', () => {
    it('uses the desktop camera and light with the design thickness, and accepts a custom lamp', () => {
        const spec = renderOptions({}, 1);
        expect(spec).toMatchObject({ width: 320, height: 240, observer: '2', illuminant: 'LED-B3' });
        expect(spec.settings).toEqual({ ...defaultAppearanceSettings, engine: 'cpu', thicknessMm: 1 });
        const lamp = renderOptions({ illuminant: { name: 'Measured', power: [[380, 0], [501, 0], [502, 2], [503, 0], [780, 0]] } });
        expect(lamp.illuminant).toMatchObject({ name: 'Measured', power: appearanceWavelengths.map(nm => +(nm === 502)) });
    });

    it.each([
        { width: 0 }, { height: 2049 }, { width: 23.5 }, { zoom: -1 }, { diameterMm: 0 }, { lampSizeDeg: 0 },
        { yawDeg: '20' }, { reflectionOnly: 1 }, { quality: 'automatic' }, { surround: '../room' }, { illuminant: 'F10' },
        { illuminant: { power: [[380, 0], [780, -1]] } }, { illuminant: { power: [[400, 1], [700, 1]] } },
        { stepPath: 'file.txt' }, { shape: 'cad' }, { shape: 'flat', stepPath: 'part.step' }, { misspelled: 1 },
        { exteriorMedium: 1.33 }, { exteriorMedium: '  ' }, { exteriorMedium: null },
    ])('refuses invalid options before starting a calculation (%j)', options => {
        expect(() => renderOptions(options)).toThrow();
    });

    it('uses the same coating choices as the window without changing the source design', () => {
        const design = makeDefaultDesign();
        const original = JSON.stringify(design);
        const first = listAppearanceCoatings()[0]!;
        const { payload } = prepareRender(design, renderOptions({}), { front: first.id, back: 'ground' });
        expect(payload.designs[0]!.frontLayers.length).toBeGreaterThan(0);
        expect(payload.evalModes).not.toContain('platePaths');
        expect(() => prepareRender(design, renderOptions({}), { 1: 'bare' })).toThrow('Invalid face');
        expect(() => prepareRender(design, renderOptions({}), { back: 'invalid' })).toThrow('Unknown coating');
        expect(JSON.stringify(design)).toBe(original);
    });

    it('uses the scene medium on both plate paths and the rim even for a matched single-surface import', () => {
        const plate = { ...makeDefaultDesign(), incidentMedium: 'EVA', exitMedium: 'BK7' };
        for (const exteriorMedium of [undefined, 'H2O']) {
            const medium = exteriorMedium ?? 'Air';
            const { payload } = prepareRender(plate, renderOptions({ exteriorMedium }), { rim: listAppearanceCoatings()[0]!.id });
            expect(payload.evalModes.slice(-2)).toEqual(['platePaths', 'platePaths']);
            for (const design of payload.designs.slice(-2)) {
                expect(design).toMatchObject({ incidentMedium: medium, exitMedium: medium, substrate: { material: 'BK7' } });
            }
            const rim = payload.designs.find(d => d.frontLayers.length > 0);
            expect(rim?.incidentMedium).toBe(medium);
        }
        expect(plate).toMatchObject({ incidentMedium: 'EVA', exitMedium: 'BK7' });
    });

    it('supports independent rim assignments without changing the plate calculation', () => {
        const design = makeDefaultDesign();
        const plate = renderOptions({});
        const set = (rim: string) => prepareRender(design, plate, { rim }).payload;
        const bare = prepareRender(design, plate).payload;
        expect(set('bare')).toEqual(bare);
        expect(set('ground')).toEqual(bare);
        expect(set('blackened')).toEqual(bare);
        const coated = set(listAppearanceCoatings()[0]!.id);
        expect(coated.designs.length).toBeGreaterThan(bare.designs.length);
        expect(coated.designs.slice(-2)).toEqual(bare.designs.slice(-2));
    });

    it('maps one-based STEP faces, including a coating repeated on multiple faces', () => {
        const faces = ['0:0', '2:0', '2:1'].map(id => ({ id, number: 1, partName: '', start: 0, count: 3 }));
        const cad: CadModel = { name: 'lens', faces, positions: new Float64Array(), indices: new Uint32Array(),
            normals: new Float32Array(), bounds: { min: [0, 0, 0], max: [1, 1, 1] } };
        const spec = renderOptions({ stepPath: 'lens.step' });
        expect(spec.settings.shape).toBe('cad');
        const design = makeDefaultDesign();
        const set = (assignments: unknown) => prepareRender(design, spec, assignments, cad);
        const { id } = listAppearanceCoatings()[0]!;
        expect(set({ 1: id, 3: id }).payload).toEqual(set({ 2: id }).payload);
        const dark = set({ 1: 'blackened', 2: 'ground', 3: 'blackened' });
        const { lambdas: lambda, thetas } = dark.payload.params;
        const series = thetas.map(theta => ({ theta, R: lambda.map(() => .04), T: lambda.map(() => .96) }));
        const view = dark.scene(dark.payload.designs.map(() => ({ lambda, series })));
        expect(view.blackenedFaces).toEqual(new Set(['0:0', '2:1']));
        expect(view.groundFaces).toEqual(new Set(['2:0']));
        expect(() => set({ 4: id })).toThrow('Invalid face');
        expect(() => set({ rim: id })).toThrow('Invalid face');
    });

    it('returns a lossless PNG with the same center samples as the CPU viewport', async () => {
        const spec = renderOptions({ quality: 'draft', surround: 'dark', lampIntensity: 2, width: 32, height: 24 });
        const { payload, scene } = prepareRender(makeDefaultDesign(), spec);
        const { lambdas: lambda, thetas } = payload.params;
        const series = thetas.map(theta => ({ theta, R: lambda.map(() => .04), T: lambda.map(() => .96) }));
        const ground = prepareRender(makeDefaultDesign(), spec, { back: 'ground' });
        const view = ground.scene(ground.payload.designs.map(() => ({ lambda, series })));
        const pixels = renderPixels(view, spec.width, spec.height);
        const sample = createAppearanceSampler(view, spec.width, spec.height);
        const png = Buffer.from(await pngBase64(pixels), 'base64');
        expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a');
        expect(png.readUInt32BE(16)).toBe(spec.width);
        expect(png.readUInt32BE(20)).toBe(spec.height);
        expect(png.toString('ascii', 37, 41)).toBe('sRGB');
        for (let start = 8; start < png.length;) {
            const end = start + 8 + png.readUInt32BE(start);
            expect(png.readUInt32BE(end)).toBe(crc32(png.subarray(start + 4, end)));
            start = end + 4;
        }
        const idat = png.indexOf('IDAT');
        const bytes = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
        const offset = (4 * spec.width + 1) * 12 + 1 + 4 * 16;
        expect([...bytes.subarray(offset, offset + 4)]).toEqual([...encodeAppearancePixel(sample(16.5, 12.5), spec.settings.exposureEv), 255]);
        expect(() => scene([])).toThrow('Missing coating spectra');
    });
});
