import { afterEach, expect, it, vi } from 'vitest';
import { makeDefaultDesign } from '../../io/newDesign.js';
import { newBlock } from '../blocks.js';
import { gatherDesignData } from '../reportData.js';
import { computeIntegrals } from './sectionData.js';

const design = { ...makeDefaultDesign('Report'), frontLayers: [{ material: 'builtin:SiO2', thickness: 100 }] };

afterEach(() => vi.unstubAllGlobals());

it('integrates the selected polarization at oblique incidence', async () => {
    vi.stubGlobal('electronAPI', { analysisEvaluate: async (operation: string, payload: { spectra: { T: number[] }[] }) => {
        if (operation === 'opticalSpectra') return [{ lambda: [400, 500], series: [{ theta: 60,
            T: [0.6, 0.6], R: [0.4, 0.4], A: [0, 0], Ts: [0.4, 0.4], Rs: [0.6, 0.6], As: [0, 0],
            Tp: [0.8, 0.8], Rp: [0.2, 0.2], Ap: [0, 0] }] }];
        expect(operation).toBe('integralValues');
        return [{ Tvis: { value: payload.spectra[0]!.T[0] } }];
    } });

    for (const [pol, value] of [['s', 0.4], ['p', 0.8], ['avg', 0.6]] as const) {
        const result = await computeIntegrals(design, { pol, theta: 60 });
        expect(result).toMatchObject({ pol, values: { Tvis: { value } } });
    }
});

it('reports why the worksheet could not be calculated', async () => {
    const message = 'Witness glass has no refractive index at 550 nm.';
    vi.stubGlobal('electronAPI', { analysisEvaluate: async () => ({ rows: [], chips: [], xEnd: 0,
        error: { code: 'MATERIAL_HAS_NO_INDEX', materialId: 'witness:glass', lambdaNm: 550, message } }) });
    const block = newBlock('worksheet');
    const data = await gatherDesignData(design, [block]);
    expect(data.blocks[block.id]).toEqual({ error: message });
});
