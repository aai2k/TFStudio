import { expect, it } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign, type SavedDesign } from '../../../../utils/io/newDesign.js';
import { monteCarloRequest } from '../../../../utils/physics/errorAnalysis/monteCarloRequest.js';
import { buildErrorOption } from './ErrorChart.js';
import { buildViewTrialOption } from './TrialPlot.js';
import type { CompletedMonteCarloView } from './monteCarloTypes.js';

it.each([
    { xUnit: 'nm' as const, boundary: 47, total: 137 },
    { xUnit: 'FWOT' as const, boundary: 0.125, total: 0.481 },
])('uses the saved back coating colors and exact $xUnit extent for both field plots', ({ xUnit, boundary, total }) => {
    const design: SavedDesign = {
        ...makeDefaultDesign('Back coating'),
        backLayers: [
            { material: 'TiO2', thickness: 60 },
            { material: 'Air', thickness: 0 },
            { material: 'BK7', thickness: 47 },
        ],
        environments: [
            { id: 'base' },
            { id: 'other', materialSwaps: { BK7: 'SiO2' }, thicknessFactors: { TiO2: 1.5 } },
        ],
    };
    const snapshot = monteCarloRequest(design, {}, { samplesOnly: true });
    const spread = {
        x: [0, boundary, total], layerBounds: [0, boundary, total], xUnit,
        theory: [40, 45, 70], mean: [40, 44, 75], stdev: [0, 1, 2],
        envLower: [40, 43, 73], envUpper: [40, 45, 77], validCounts: [2, 2, 2],
    };
    const completed: CompletedMonteCarloView = {
        resultId: 'field', completionOrder: 1, key: 'field', environment: { id: 'other', number: 2, name: null },
        view: { kind: 'field', side: 'back', theta: 0, polarization: 's', wavelengthNm: 550,
            quantity: 'fractionSquared', component: 'total', xUnit, axisRefNm: 550 },
        spread, corridorSigma: 1, showEnvelope: false,
    };
    const style = { c: getPalette('Light'), t: en, color: '#222', snapshot };
    const options = [
        buildErrorOption({ ...style, result: completed, corridorSigma: 1, showEnvelope: false }),
        buildViewTrialOption({ ...style, completed, curve: { ...spread, values: [39, 42, 75] }, name: 'Trial 1' }),
    ];
    for (const option of options) {
        expect(option.xAxis).toMatchObject({ min: 0, max: total });
        const series = option.series;
        expect(Array.isArray(series) && series.at(-1)).toMatchObject({
            markArea: {
                silent: true,
                data: [
                    [{ xAxis: 0, itemStyle: { color: '#00a5c8' } }, { xAxis: boundary }],
                    [{ xAxis: boundary, itemStyle: { color: '#e8a600' } }, { xAxis: total }],
                ],
            },
            markLine: { data: [{ xAxis: boundary }] },
        });
    }
});
