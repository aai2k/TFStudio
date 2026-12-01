import { afterEach, expect, it, vi } from 'vitest';
import { makeDefaultDesign, type SavedDesign } from '../../../../utils/io/newDesign.js';
import { computeCurveResults } from './curveRunner.js';
import { runSurfaceSweep, type SurfaceSpec } from './surfaceRunner.js';
import type { Curve } from './curveEdits.js';

const design: SavedDesign = {
    ...makeDefaultDesign(),
    frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
    meritOperands: [
        { id: 'base-row', enabled: true, env: 'base' },
        { id: 'wet-row', enabled: true, env: 'wet' },
        { id: 'shared-row', enabled: true },
    ],
    environments: [
        { id: 'base' },
        { id: 'wet', incidentMedium: 'builtin:H2O', thicknessFactors: { 'builtin:SiO2': 1.5 } },
    ],
};

const swept = { quantity: 'sweep', polarization: 'avg', side: 'front' };
const optical = { quantity: 'T', polarization: 'avg', side: 'front' };
const merit = { quantity: 'MF', polarization: 'avg', side: 'front' };
const curve: Curve = {
    id: 'plot', label: 'Plot', visible: true, width: 1, dash: 'solid', color: '#000',
    sweep: 'wavelength', env: 'wet', rangeFrom: 500, rangeTo: 600, rangeStep: 100,
    lambdaFixed_nm: 550, aoiFixed_deg: 30, x: swept, y: optical,
};
const surface: SurfaceSpec = {
    env: 'wet', z: 'T', surfaceMode: 'front', polarization: 'avg', fixedLambda_nm: 550, fixedAOI_deg: 30,
    xVar: 'wavelength', xFrom: 500, xTo: 600, xSteps: 2,
    yVar: 'aoi', yFrom: 0, yTo: 30, ySteps: 2,
};

function requestRecorder() {
    return vi.fn(async (_operation: string, payload: object) => {
        const { designs, points } = payload as { designs: SavedDesign[]; points: { design: number }[] };
        return { values: points.map(point => ({ T: designs[point.design]!.incidentMedium === 'builtin:H2O' ? .6 : .8, mf: 1 })) };
    });
}

afterEach(() => vi.unstubAllGlobals());

it('evaluates a curve and a surface in their selected environment', async () => {
    const run = requestRecorder();
    const curves = await computeCurveResults([
        curve,
        { ...curve, id: 'base', env: 'base' },
        { ...curve, id: 'layer', sweep: 'thk:0', rangeFrom: 50, rangeTo: 100, rangeStep: 50 },
    ], design, run);
    expect(curves.plot?.y).toEqual([.6, .6]);
    expect(curves.base?.y).toEqual([.8, .8]);
    expect(curves.layer?.x).toEqual([50, 100]);
    const layerRequest = run.mock.calls.find(([, payload]) => (payload as { designs: SavedDesign[] }).designs.length === 2);
    expect(layerRequest?.[1]).toMatchObject({
        designs: [{ frontLayers: [{ thickness: 75 }] }, { frontLayers: [{ thickness: 150 }] }],
    });

    vi.stubGlobal('electronAPI', { analysisEvaluate: run });
    const setSurfaceResult = vi.fn();
    await runSurfaceSweep({ surfaceSpec: surface, design, setComputing: vi.fn(), setSurfaceResult });
    expect(setSurfaceResult).toHaveBeenCalledWith(expect.objectContaining({ ok: true, z: [[.6, .6], [.6, .6]] }));
});

it('scopes merit operands independently of the optical axis', async () => {
    const run = requestRecorder();
    const both = { ...curve, x: optical, y: merit, sweep: 'thk:0', rangeFrom: 50, rangeTo: 100, rangeStep: 50 };
    await computeCurveResults([{ ...both, meritEnv: 'base' }, { ...both, meritEnv: 'all' }], design, run);
    const requests = run.mock.calls.map(([, request]) => request as { designs: SavedDesign[]; quantity: { family: string } });
    const meritRequests = requests.filter(request => request.quantity.family === 'merit');
    expect(meritRequests[0]!.designs).toEqual([
        expect.objectContaining({ meritOperands: [design.meritOperands![0], design.meritOperands![2]] }),
        expect.objectContaining({ meritOperands: [design.meritOperands![0], design.meritOperands![2]] }),
    ]);
    expect(meritRequests[0]!.designs[0]).not.toHaveProperty('environments');
    expect(meritRequests[1]!.designs[0]?.meritOperands).toEqual(design.meritOperands);
    const opticalRequest = requests.find(request => request.quantity.family === 'optical');
    expect(opticalRequest?.designs[0]?.incidentMedium).toBe('builtin:H2O');
});

it('rejects an oversized surface before sending its points', async () => {
    const run = requestRecorder();
    vi.stubGlobal('electronAPI', { analysisEvaluate: run });
    const setSurfaceResult = vi.fn();
    const surfaceSpec = { ...surface, xFrom: 400, xTo: 800, xStep: 1e-8 };
    await runSurfaceSweep({ surfaceSpec, design, setSurfaceResult, setComputing: vi.fn() });
    expect(run).not.toHaveBeenCalled();
    expect(setSurfaceResult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, errorKey: 'errGridTooLarge' }));
});
