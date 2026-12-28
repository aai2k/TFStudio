import { expect, it } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { logValue } from '../../../../utils/physics/optimizer/logReadings.js';
import { buildEllipsometryOption } from '../ellipsometryEvaluation/EllipsometryChart.js';
import { measuredEllipsometryOverlays } from '../ellipsometryEvaluation/model.js';
import { measuredBandCurves } from './bandCurves.js';
import { buildChartOption } from './model.js';

const colors = { background: '#222', paper: '#333', text: '#ddd', grid: '#444' };
const target = {
    type: 'MCURVE', enabled: true, id: 'm', curveName: 'Sample <A>', curveId: 'original',
    quantity: 'T', aoi: 45, pol: 's', sampleLambdas: [500, 550, 600], sampleTargets: [0.2, 0.8, 0.2],
};

function hover(option: ReturnType<typeof buildChartOption>, nm: number) {
    const tip = option.tooltip as { formatter: (items: object[]) => string };
    return tip.formatter([{ seriesIndex: 0, marker: '', axisValue: nm, value: [nm, 40] }]);
}

function spectrum(targetsVisible: boolean, fit = target, angles = [45]) {
    return buildChartOption({
        data: { lambda: [400, 549, 700], series: angles.map(theta => ({ theta, T: [0, 0.4, 0] })) },
        showCurves: { T: true }, targetsVisible, curveLabels: en.opticalEval.curveLabels, legendNames: en.legendNames,
        targets: [fit, { ...target, id: 'b', curveName: 'Second', sampleTargets: [0.2, 0.6, 0.2] },
            { ...target, enabled: false, curveName: 'Disabled' }, { ...target, quantity: 'PSI', curveName: 'Psi' }],
        paperColor: colors.paper, bgColor: colors.background, gridColor: colors.grid, textColor: colors.text,
        spectralTitles: en.spectralAxis, spectralUnit: 'nm', lamRange: { min: 400, max: 700 },
    });
}

it.each([{ angles: [45] }, { angles: [0, 45] }, { angles: [22.5] }])('shows computed angles $angles in the tooltip', ({ angles }) => {
    const text = hover(spectrum(false, target, angles), 549);
    for (const angle of angles) expect(text).toContain(`T avg @ ${angle}°`);
});

it('reads each same-style MCURVE independently on its own grid and escapes imported names', () => {
    const chart = spectrum(true);
    const text = hover(chart, 549);
    expect(text).toContain('T (s) @ 45° · MCURVE 1 · Sample &lt;A&gt;');
    expect(text).toContain('MCURVE 2 · Second');
    expect(text).toContain('550 nm');
    expect(text).toMatch(/80(\.0+)?%/);
    expect(text).toMatch(/60(\.0+)?%/);
    expect(text).not.toMatch(/Disabled|Psi|<A>/);
    expect(hover(chart, 430)).not.toContain('MCURVE');
    expect(hover(spectrum(false), 549)).not.toContain('MCURVE');
});

it('shares an identical measured trace and keeps a distinct fit grid selectable', () => {
    const curve = makeMeasuredCurve({ ...target, id: target.curveId, x: target.sampleLambdas, y: target.sampleTargets });
    const bands = (visible: boolean) => measuredBandCurves([{ ...curve, visible }],
        [target, { ...target, sampleTargets: [0.3, 0.5, 0.3] }], 'percent', [400, 800], en.opticalEval);
    const visible = bands(true);
    expect(visible).toHaveLength(2);
    expect(visible[0]!.label).toMatch(/Measured.*MCURVE 1/);
    expect(visible[1]!.label).toContain('MCURVE 2');
    const hidden = bands(false);
    expect(hidden).toHaveLength(2);
    expect(hidden[0]!.id).toBe(visible[0]!.id);
    expect(hidden[0]!.id).not.toBe(hidden[1]!.id);
    expect(hidden[1]).toMatchObject({ samples: { y: [0.3, 0.5, 0.3] } });
});

it('keeps copied rows selectable and both names when a shared import is renamed or hidden', () => {
    const curve = makeMeasuredCurve({ ...target, id: target.curveId, name: 'Renamed', x: target.sampleLambdas, y: target.sampleTargets });
    const bands = (visible: boolean) => measuredBandCurves([{ ...curve, visible }],
        [target, { ...target, id: 'copy' }], 'percent', [400, 800], en.opticalEval);
    const shown = bands(true);
    expect(shown).toHaveLength(2);
    expect(shown[0]!.label).toMatch(/MCURVE 1.*Sample <A>.*Renamed/);
    expect(shown[1]!.label).toContain('MCURVE 2');
    expect(bands(false).map(row => row.id)).toEqual(shown.map(row => row.id));
});

it('keeps numeric and string merit IDs distinct', () => {
    const rows = [7, '7'].map(id => ({ ...target, id }));
    const bands = measuredBandCurves([], rows, 'percent', [400, 800], en.opticalEval);
    expect(new Set(bands.map(row => row.id)).size).toBe(2);
});

it('matches a dB fit to its original readings without merging changed data', () => {
    const y = [0.02, 0.3, 0.1];
    const curve = makeMeasuredCurve({ ...target, id: target.curveId, x: target.sampleLambdas, y });
    const db = { ...target, quantity: 'TDB', sampleTargets: y.map(value => logValue('dB', value)) };
    const bands = (values: number[]) => measuredBandCurves([{ ...curve, y: values }], [db], 'percent', [400, 800], en.opticalEval);
    expect(bands(y)).toHaveLength(1);
    expect(bands(y)[0]).toMatchObject({ samples: { y } });
    expect(bands([0.02, 0.3000001, 0.1])).toHaveLength(2);
});

it('matches a fit saved by a different math library within dB rounding precision', () => {
    const y = [0.62649, 0.50437, 0.30944];
    const curve = makeMeasuredCurve({ ...target, id: target.curveId, x: target.sampleLambdas, y });
    const saved = y.map(value => logValue('dB', value) * (1 + 2 * Number.EPSILON));
    const fit = { ...target, quantity: 'TDB', sampleTargets: saved };
    expect(measuredBandCurves([curve], [fit], 'percent', [400, 800], en.opticalEval)).toHaveLength(1);
});

it('orders paired fit samples for the tooltip and Measure without editing the saved row', () => {
    const fit = { ...target, sampleLambdas: [400, 600, 500, 700], sampleTargets: [0.1, 0.2, 0.8, 0.3] };
    const bands = measuredBandCurves([], [fit], 'percent', [400, 800], en.opticalEval);
    expect(bands[0]).toMatchObject({ samples: { x: [400, 500, 600, 700], y: [0.1, 0.8, 0.2, 0.3] } });
    expect(hover(spectrum(true, fit), 510)).toMatch(/500 nm.*80(\.0+)?%/);
    expect(fit.sampleLambdas).toEqual([400, 600, 500, 700]);
    expect(fit.sampleTargets).toEqual([0.1, 0.2, 0.8, 0.3]);
});

it('distinguishes a sample near the pointer in both directions', () => {
    const fit = { ...target, sampleLambdas: [1500, 1550.03, 1600] };
    expect(hover(spectrum(true, fit), 1550)).toMatch(/1550 nm.*1550\.03 nm/);
    const other = { ...target, sampleLambdas: [1500, 1550, 1600] };
    expect(hover(spectrum(true, other), 1550.03)).toMatch(/1550\.03 nm.*1550 nm/);
});

it('keeps every fit sample and converts TDB back to fractional T for Measure', () => {
    const x = Array.from({ length: 801 }, (_, i) => 400 + i / 2);
    const db = { ...target, quantity: 'TDB', sampleLambdas: x, sampleTargets: x.map((_, i) => i === 401 ? -10 : 0) };
    const bands = measuredBandCurves([], [db, { ...target, quantity: 'R' }, { ...target, quantity: 'DEL' },
        { ...target, enabled: false }, { ...target, sampleLambdas: [900, 920, 930] }], 'OD', [400, 800], en.opticalEval);
    expect(bands).toHaveLength(1);
    expect(bands[0]).toMatchObject({ key: 'Ts', aoi: 45, samples: { x, y: x.map((_, i) => i === 401 ? 0.1 : 1) } });
});

it('reads imported Ψ and Δ and a separate fit in the plotted convention, side and wavelength range', () => {
    const psi = makeMeasuredCurve({ name: 'Witness', quantity: 'PSI', aoi: 70, x: [500, 550, 600], y: [30, 31, 32] });
    const delta = { ...psi, id: 'delta', quantity: 'DEL', deltaConvention: 'reversed', y: [5, 10, 15] };
    const design = { measuredEllipsometry: [psi, delta, { ...psi, name: 'Back', side: 'back' }],
        meritOperands: [{ ...target, quantity: 'PSI', curveName: 'Fit', sampleLambdas: [500, 575, 550, 600], sampleTargets: [20, 25, 21, 22] }] };
    const view = { mode: 'spectral', side: 'front', showPsi: true, showDelta: true, deltaConvention: 'azzam' };
    const data = { x: [400, 549, 700], psi: [42, 40, 35], delta: [20, 22, 24] };
    const option = buildEllipsometryOption(data, colors, en.spectralAxis.nm, {
        overlays: measuredEllipsometryOverlays(design, view), names: en.legendNames, spectral: true,
    });
    const text = hover(option, 549);
    expect(text).toContain('Witness (Ψ meas @ 70°)');
    expect(text).toContain('Witness (Δ meas @ 70°)');
    expect(text).toContain('550 nm');
    expect(text).toContain('31°');
    expect(text).toContain('350°');
    expect(text).toContain('21°');
    expect(text).not.toContain('Back');
    expect(hover(option, 650)).not.toContain('Witness');
});
