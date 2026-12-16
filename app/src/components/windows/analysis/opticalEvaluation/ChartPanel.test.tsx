import { useState } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { drawChart } from '../../../ui/plotSurface.js';
import { ChartPanel } from './ChartPanel.js';

vi.mock('../../../ui/plotSurface.js', () => ({ drawChart: vi.fn(), useChartTeardown: vi.fn() }));
vi.mock('./BandReadout.js', () => ({ BandReadout: () => null }));

function Plot({ editMode = false }) {
    const [measure, setMeasure] = useState(false);
    return <ChartPanel t={en} oe={en.opticalEval} c={getPalette()} measure={measure} setMeasure={setMeasure}
        data={{ lambda: [400, 800], series: [] }} lamRange={{ min: 400, max: 800 }} spectralUnit="nm"
        design={{}} spectrumViews={[]} rangeMaterials={[]} showCurves={{}} showTargets={false} targets={[]}
        editMode={editMode} onCreateTarget={vi.fn()} onEditTarget={vi.fn()} onDeleteTarget={vi.fn()}/>;
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('toggles Measure on right-click and leaves Shift and target editing to their own menus', () => {
    vi.stubGlobal('echarts', {});
    const { container, rerender } = render(<Plot/>);
    const plot = vi.mocked(drawChart).mock.calls[0]![0]!;
    const overlay = () => container.querySelector('.oe-band-drag');
    expect(fireEvent.contextMenu(plot)).toBe(false);
    expect(overlay()).toBeTruthy();
    expect(fireEvent.contextMenu(overlay()!, { shiftKey: true })).toBe(true);
    expect(overlay()).toBeTruthy();
    expect(fireEvent.contextMenu(overlay()!)).toBe(false);
    expect(overlay()).toBeNull();
    rerender(<Plot editMode/>);
    expect(fireEvent.contextMenu(plot)).toBe(true);
    rerender(<Plot/>);
    expect(overlay()).toBeNull();
});
