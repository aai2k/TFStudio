import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeCoatingEntry } from '../../../../utils/coatingLibrary/entryModel.js';
import { disposeChart, drawChart } from '../../../ui/plotSurface.js';
import { PreviewPlot } from './PreviewPlot.js';

vi.mock('../../../ui/plotSurface.js', () => ({ drawChart: vi.fn(), disposeChart: vi.fn(), useChartTeardown: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('clears the previous plot and skips evaluation when the requested span has no material data', async () => {
    const evaluate = vi.fn(async () => [{ lambda: [450, 700], series: [{ R: [.04, .05], T: [.96, .95], A: [0, 0] }] }]);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const entry = makeCoatingEntry({
        name: 'Film on BK7', substrate: 'BK7', band: [450, 700], layers: [{ material: 'SiO2', thickness: 100 }],
    });
    const props = { c: getPalette(), ts: en.coatingLibrary, lambdaAxis: en.spectralAxis.lambdaShort, noCoverage: en.coatingChooser.noCoverage };
    const { rerender } = render(h(PreviewPlot, { ...props, entry }));
    await waitFor(() => expect(drawChart).toHaveBeenCalled());
    vi.mocked(disposeChart).mockClear();

    rerender(h(PreviewPlot, { ...props, entry: { ...entry, preview: [3000, 5000] } }));
    expect(screen.getByText(en.coatingChooser.noCoverage)).toBeTruthy();
    expect(disposeChart).toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalledTimes(1);
});
