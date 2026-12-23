import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../../constants/locales/en.js';
import { designRangeCoverage, rangeMaterials, uncoveredMaterialRegions } from '../../utils/materials/materialRange.js';
import { parseMaterialDoc, riiToMaterialEntry } from '../../utils/materials/riiDatabase.js';
import { useMaterialsLambdaNotice, useMaterialsRangeNotice, useMeritRangeNotice } from './MaterialRangeNotice.js';

// Amotchkina et al. (2020), with just the endpoints of the separate k table.
const page = parseMaterialDoc({ DATA: [
    { type: 'formula 5', wavelength_range: '0.4 14', coefficients: '1.484489 5.4996e-5 -2 2.6266e-3 -4' },
    { type: 'tabulated k', data: '9.01680 0.00E+00\n13.9750 7.04E-02' },
] }, 'main/YbF3/nk/Amotchkina.yml');
const film = riiToMaterialEntry(page, 'Amotchkina', 'YbF3')!;
const design = {
    materials: { 'lab:YbF3': film },
    frontLayers: [{ material: 'lab:YbF3', thickness: 100 }],
    meritOperands: [{ enabled: true, type: 'RAV', lambdaStart: 400, lambdaEnd: 800 }],
};
const materials = rangeMaterials(design);

it('keeps the k table limits for fitting without warning about visible YbF3 targets or plots', () => {
    expect(designRangeCoverage(design, [400, 800]).covered).toEqual([9016.8, 13975]);
    expect(uncoveredMaterialRegions(materials, [400, 800])).toEqual([]);
    const { result } = renderHook(() => ({
        spectrum: useMaterialsRangeNotice(materials, 400, 800, en),
        point: useMaterialsLambdaNotice(materials, 550, en),
        merit: useMeritRangeNotice(design, en),
    }));
    expect(result.current).toEqual({ spectrum: null, point: null, merit: null });
});

it('warns only over the part of the plot below the start of the n formula', () => {
    expect(uncoveredMaterialRegions(materials, [350, 800])).toEqual([
        { x0: 350, x1: 400, materials: [film.name] },
    ]);
    const outside = { ...design, meritOperands: [{ enabled: true, type: 'RAV', lambdaStart: 350, lambdaEnd: 800 }] };
    const { result } = renderHook(() => useMeritRangeNotice(outside, en));
    expect(result.current?.detail).toContain(film.name);
});

it('keeps the warning and fix at the nonzero k endpoint', () => {
    const fix = vi.fn();
    const { result } = renderHook(() => useMaterialsRangeNotice(materials, 400, 14000, en, fix));
    expect(uncoveredMaterialRegions(materials, [400, 14000])).toEqual([
        { x0: 13975, x1: 14000, materials: [film.name] },
    ]);
    result.current?.action?.onClick();
    expect(fix).toHaveBeenCalledWith([400, 13975]);
});

it('extends the high side independently and treats even a small positive k as nonzero', () => {
    const reversed = { ...film, kTable: [{ lam_um: 0.5, k: 1e-12 }, { lam_um: 0.6, k: 0 }] };
    const entries = rangeMaterials({ ...design, materials: { 'lab:YbF3': reversed } });
    expect(uncoveredMaterialRegions(entries, [400, 14000])).toEqual([
        { x0: 400, x1: 500, materials: [film.name] },
    ]);
});

it('checks the held k after applying a trial material offset', () => {
    const trial = (dk: number) => rangeMaterials({
        materials: { ...design.materials, trial: { name: 'Trial', shiftOf: 'lab:YbF3', dk } },
        frontLayers: [{ material: 'trial' }],
    });
    expect(uncoveredMaterialRegions(trial(0), [400, 800])).toEqual([]);
    expect(uncoveredMaterialRegions(trial(0.001), [400, 800])).toEqual([
        { x0: 400, x1: 800, materials: ['Trial'] },
    ]);
});

it('does not infer an n range from a fallback or extend tabulated n past a zero k endpoint', () => {
    const unknown = { ...film, rangeDeclared: false };
    const rows = { name: film.name, formulaNum: -1, tabData: [[500, 1.5, 0], [800, 1.4, 0]] };
    for (const record of [unknown, rows]) {
        const entries = rangeMaterials({ ...design, materials: { 'lab:YbF3': record } });
        expect(uncoveredMaterialRegions(entries, [400, 500])).toEqual([
            { x0: 400, x1: 500, materials: [film.name] },
        ]);
    }
});
