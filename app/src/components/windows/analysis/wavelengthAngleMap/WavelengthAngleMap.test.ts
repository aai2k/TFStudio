import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { useLiveDesign } from '../../../../state/useLiveDesign.js';
import { wavelengthAngleMapSession } from './sessionState.js';
import { WavelengthAngleMap } from './WavelengthAngleMap.js';

vi.mock('../../../../state/useLiveDesign.js', async importOriginal => ({
    ...await importOriginal<typeof import('../../../../state/useLiveDesign.js')>(),
    useLiveDesign: vi.fn(),
}));

vi.mock('../plotEngine/charts.js', () => ({
    SurfaceChart: ({ result }: { result: { z: number[][] } | null }) =>
        h('output', null, result && JSON.stringify(result.z)),
}));

afterEach(() => {
    cleanup();
    wavelengthAngleMapSession.reset();
    vi.unstubAllGlobals();
});

it.each([
    ['front', 'front_only', 'side', []],
    ['back', 'back_only', 'side', []],
    ['total', 'front_only', 'total', []],
    ['back', 'back_only', 'side', [{ material: 'builtin:SiO2', thickness: 100 }]],
] as const)('draws the %s map even when the selected side is bare (%s, %s, %j)', async (side, surfaceMode, mfEvalMode, frontLayers) => {
    const design = { ...makeDefaultDesign(), surfaceMode, mfEvalMode, frontLayers: [...frontLayers] };
    vi.mocked(useLiveDesign).mockReturnValue({ design, preview: false });
    wavelengthAngleMapSession.write(design, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    const values = [0.04, 0.041, 0.05, 0.051];
    const analysisEvaluate = vi.fn().mockResolvedValue({ values: values.map(R => ({ R })) });
    vi.stubGlobal('electronAPI', { analysisEvaluate });

    render(h(WavelengthAngleMap, { c: getPalette('Charcoal'), t: en }));

    expect(await screen.findByText('[[0.04,0.041],[0.05,0.051]]')).toBeTruthy();
    expect(analysisEvaluate).toHaveBeenCalledWith('plotPoints', expect.objectContaining({
        quantity: { family: 'optical', polarization: 'avg', side },
    }));
});
