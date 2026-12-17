import { describe, expect, it } from 'vitest';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { initCatalogs } from '../../../../utils/materials/catalogManager.js';
import { constantsAt, fitJobs, solverRecord, type FitJob } from './fitModel.js';
import { inside, library, polarToXY, positionsFor, resolveRows, worksheet, xyToPolar, type Design, type Position } from './model.js';
import { atWavelength, fitSurface, mesh } from './surfaceModel.js';
import { surfaceFields, surfacePoints, type SurfaceRow } from './surfaceSamples.js';
import { dragEdge, plateFrame, zoomAt } from './plateViewport.js';

const wavelengths = [450, 470, 490, 510, 530, 550, 570, 590, 610, 630];
function curve(quantity: string, id: string, angle = 0) {
    return makeMeasuredCurve({ id, name: id, quantity, aoi: angle, x: wavelengths, y: wavelengths.map(() => 0.4) });
}
const position: Position = { id: 'site', number: 1, xy: null, refs: { T: 'T', R: 'R', PSI: 'P', DEL: 'D' } };

describe('measurement worksheet', () => {
    it('keeps the coordinate under the zoom anchor and resizes around the substrate center', () => {
        const geometry = { shape: 'rectangle' as const, width: 120, height: 80 };
        const camera = { zoom: 1, offset: [0, 0] as [number, number] };
        const anchor: [number, number] = [236, 57];
        const before = plateFrame(geometry, [380, 215], camera).toWorld(anchor);
        const after = plateFrame(geometry, [380, 215], zoomAt(camera, anchor, 2.5)).toWorld(anchor);
        expect(after[0]).toBeCloseTo(before[0]);
        expect(after[1]).toBeCloseTo(before[1]);
        expect(dragEdge(geometry, 'x-', [-60, 10], [-73, 10])).toEqual({ ...geometry, width: 146 });
        expect(dragEdge(geometry, 'y-', [5, -40], [5, -50])).toEqual({ ...geometry, height: 100 });
        expect(dragEdge({ ...geometry, shape: 'circle' }, 'radius', [60, 0], [64, 48]).width).toBe(160);
    });

    it('fits both families independently and invalidates edits without treating a rename as a data edit', () => {
        const design: Design = { ...makeDefaultDesign(), measuredCurves: [curve('T', 'T'), curve('R', 'R')],
            measuredEllipsometry: [curve('PSI', 'P', 70), curve('DEL', 'D', 70)] };
        const jobs = () => fitJobs(design, resolveRows([position], library(design)), worksheet(design).settings);
        const initial = jobs();
        expect(initial.map(job => job.family)).toEqual(['photometry', 'ellipsometry']);
        expect(initial[0]!.prepare()).toMatchObject({ request: { channels: [{ quantity: 'T' }, { quantity: 'R' }], sample: { geometry: 'slab' } } });
        expect(initial[1]!.prepare()).toMatchObject({ request: { channels: [{ quantity: 'PSI' }, { quantity: 'DEL' }], sample: { geometry: 'coating' } } });
        design.measuredCurves![0] = { ...design.measuredCurves![0]!, name: 'Renamed' };
        expect(jobs()[0]!.signature).toBe(initial[0]!.signature);
        design.measuredCurves![0] = { ...design.measuredCurves![0]!, y: wavelengths.map(() => 0.45) };
        design.measuredEllipsometry!.pop();
        expect(jobs()[0]!.signature).not.toBe(initial[0]!.signature);
        expect(jobs()[1]!.prepare()).toEqual({ reason: 'ellipsometryPair' });
    });

    it('uses only the curve still assigned to a slot after a quantity edit', () => {
        const design: Design = { ...makeDefaultDesign(), measuredCurves: [curve('R', 'T'), curve('R', 'R')] };
        const jobs = fitJobs(design, resolveRows([position], library(design)), worksheet(design).settings);
        const prepared = jobs[0]!.prepare();
        expect(prepared).toMatchObject({ request: { channels: [{ quantity: 'R' }] } });
    });

    it('invalidates a fit when the witness material changes under the same catalog ID', () => {
        const install = (n: number) => initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user',
            materials: { Witness: { id: 'Witness', name: 'Witness', formulaNum: -1, tabData: [[400, n, 0], [800, n, 0]] } } } });
        const design: Design = { ...makeDefaultDesign(), measuredCurves: [curve('T', 'T')] };
        const rows = resolveRows([position], library(design));
        const settings = { ...worksheet(design).settings, substrateId: 'lab:Witness' };
        try {
            install(1.5);
            const before = fitJobs(design, rows, settings)[0]!.signature;
            install(1.7);
            expect(fitJobs(design, rows, settings)[0]!.signature).not.toBe(before);
        } finally { initCatalogs({}); }
    });

    it('skips fits and map samples for a delta curve marked as cos delta', () => {
        const delta = { ...curve('DEL', 'D', 70), cosDelta: true };
        const design: Design = { ...makeDefaultDesign(), measuredEllipsometry: [curve('PSI', 'P', 70), delta] };
        const jobs = fitJobs(design, resolveRows([position], library(design)), worksheet(design).settings);
        expect(jobs[0]!.prepare()).toEqual({ reason: 'cosDelta' });
        expect(atWavelength(delta, 550)).toBeNull();
    });

    it('keeps coordinates when changing convention and arranges rows in scan order', () => {
        const xy = polarToXY([12, 130]);
        expect(xyToPolar(xy)[0]).toBeCloseTo(12);
        expect(xyToPolar(xy)[1]).toBeCloseTo(130);
        expect(inside({ shape: 'circle', width: 20, height: 30 }, [9, 9])).toBe(false);
        expect(positionsFor({ type: 'grid', columns: 3, origin: [0, 0], step: [1, -2], serpentine: true }, 6))
            .toEqual([[0, 0], [1, 0], [2, 0], [2, -2], [1, -2], [0, -2]]);
    });
});

describe('measurement surface', () => {
    it('keeps thickness first and evaluates each family at the requested wavelength within its own fitted band', () => {
        const job: FitJob = { rowId: position.id, family: 'photometry', signature: 'fit', prepare: () => ({ reason: 'noCurves' }) };
        const fit = { rangeNm: [400, 800], n: { kind: 'cauchy', coefficients: [1.5, 0.01] }, k: { kind: 'zero', coefficients: [] } };
        const photometry = solverRecord(job, { thicknessStatus: 'fitted', thicknessNm: 200, fit });
        const ellipsometry = solverRecord({ ...job, family: 'ellipsometry' }, {
            thicknessStatus: 'unresolved', thicknessNm: 450, fit: {
                ...fit, rangeNm: [450, 600], k: { kind: 'urbach', coefficients: [0.000002, 0, 0] },
            },
        });
        const row: SurfaceRow = { ...position, curves: {}, xy: [0, 0], fits: { photometry, ellipsometry } };
        const fields = surfaceFields([row], { thickness: 'd', nm: 'nm', front: '', back: '', average: '' });
        expect(fields.map(f => f.label)).toEqual(['d · T / R', 'n · T / R', 'k · T / R', 'n · Ψ / Δ', 'k · Ψ / Δ']);
        const sample = (id: string, nm: number) => surfacePoints([row], fields.find(f => f.id === id)!, nm, 180).points[0]?.z;
        expect(sample('photometry', 900)).toBe(200);
        expect(sample('n-photometry', 500)).toBeCloseTo(1.54, 12);
        expect(sample('n-photometry', 400)).toBeCloseTo(1.5625, 12);
        expect(sample('k-photometry', 800)).toBe(0);
        expect(sample('k-ellipsometry', 500)).toBe(0.000002);
        expect(sample('k-ellipsometry', 601)).toBeUndefined();
        expect(ellipsometry.thickness).toBeUndefined();
        expect(constantsAt(photometry.fit, 399)).toBeNull();
        expect(constantsAt(solverRecord(job, { error: 'noModel', fit }).fit, 500)).toBeNull();
    });

    it('recovers a full quadratic in millimetres and confines its mesh to the measured hull', () => {
        const points = [-18, 0, 18].flatMap(x => [-12, 0, 12].map(y => ({ x, y, z: 220 + 0.2 * x - 0.75 * y + 0.04 * x * x + 0.02 * x * y - 0.03 * y * y })));
        const result = fitSurface(points, 'quadratic');
        expect(result.hull).toHaveLength(4);
        [220, 0.2, -0.75, 0.04, 0.02, -0.03].forEach((value, index) => expect(result.coefficients?.[index]).toBeCloseTo(value, 10));
        expect(result.rms).toBeLessThan(1e-10);
        expect(mesh(result.hull!, result.predict!).flat().every(p => Math.abs(p.x) <= 18 && Math.abs(p.y) <= 12)).toBe(true);
        expect(fitSurface(points.slice(0, 5), 'quadratic').error).toBe('underdetermined');
        expect(fitSurface(points.slice(0, 3), 'plane').error).toBe('fewPositions');
        expect(fitSurface(points, 'idw').predict?.(0, 0)).toBe(220);
    });

    it('interpolates Δ along the short arc, applies trim, and groups coincident samples', () => {
        const delta = makeMeasuredCurve({ id: 'D', name: 'D', quantity: 'DEL', aoi: 70, x: [500, 600], y: [350, 10] });
        expect(atWavelength(delta, 550)).toBe(360);
        expect(atWavelength({ ...delta, trimMin: 550 }, 550)).toBeNull();
        const row: SurfaceRow = { ...position, xy: [0, 0], curves: { DEL: delta }, fits: {} };
        const field = { id: 'delta', quantity: 'DEL' as const, conditions: JSON.stringify([70, '', 'front', 'azzam']) };
        const samples = surfacePoints([row, { ...row, id: 'repeat', curves: { DEL: { ...delta, y: [354, 14] } } }], field, 550, 0);
        expect(samples.points).toEqual([{ x: 0, y: 0, z: 2, count: 2 }]);
        expect(samples.ambiguous).toBe(false);
    });
});
