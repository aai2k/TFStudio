import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { initCatalogs } from '../../../../utils/materials/catalogManager.js';
import { csvFromRows } from '../../../ui/ResultsSection.js';
import { tiltedChart } from './chart.js';
import { resultColumns, resultRows, type Response } from './model.js';
import { tiltedAdmittancesSession } from './sessionState.js';
import { TiltedAdmittances } from './TiltedAdmittances.js';

vi.mock('../../optimization/synthesisShared/ChartSurface.js', () => ({
    ChartSurface: ({ buildOption }: { buildOption: () => { title: { text: string } } }) => h('output', null, buildOption().title.text),
}));

const result: Response = {
    wavelength: [450, 455],
    series: [{ id: 'lab:Film', name: 'Film', s: { re: [1, 0], im: [-0.05, 0] },
        p: { re: [1.5, null], im: [-0.01, null] }, outside: [true, false] }],
};

afterEach(() => {
    cleanup();
    tiltedAdmittancesSession.reset();
    initCatalogs({});
    vi.unstubAllGlobals();
});

it('sends a custom catalog material and keeps the previous plot visible while calculating a comparison', async () => {
    const film = { id: 'Film', name: 'Film', formulaNum: -1, tabData: [[400, 1.8, 0], [800, 1.8, 0]] };
    initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user', materials: { Film: film } } });
    tiltedAdmittancesSession.write(null, { material: 'lab:Film' });
    let finish!: (value: Response) => void;
    const run = vi.fn().mockResolvedValueOnce(result)
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('electronAPI', { analysisEvaluate: run });
    render(h(TiltedAdmittances, { c: getPalette('Light'), t: en }));
    const exportButton = screen.getByRole('button', { name: en.dataTable.export }) as HTMLButtonElement;
    await waitFor(() => expect(exportButton.disabled).toBe(false));
    expect(run).toHaveBeenCalledWith('tiltedAdmittances', expect.objectContaining({
        incidentMedium: 'builtin:Air', materials: ['lab:Film'],
        design: expect.objectContaining({ materials: { 'lab:Film': expect.objectContaining({ tabData: film.tabData }) } }),
    }));
    fireEvent.click(screen.getByText(en.tiltedAdmittances.components.im));
    expect(run).toHaveBeenCalledTimes(1);
    const plot = screen.getByRole('status');
    fireEvent.click(screen.getByText(en.tiltedAdmittances.compare));
    expect(run.mock.lastCall?.[1].materials).toEqual(['lab:Film', 'builtin:Ta2O5']);
    expect(exportButton.disabled).toBe(true);
    expect(screen.getByRole('status')).toBe(plot);
    await act(async () => finish(result));
    expect(exportButton.disabled).toBe(false);
});

it('updates the normalization in the plot title when its new curves arrive', async () => {
    let finish!: (value: Response) => void;
    const run = vi.fn().mockResolvedValueOnce(result)
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('electronAPI', { analysisEvaluate: run });
    render(h(TiltedAdmittances, { c: getPalette('Light'), t: en }));
    const plot = await screen.findByRole('status');
    const names = en.tiltedAdmittances.normalizations;
    expect(plot.textContent).toContain(names.ordinary);
    fireEvent.click(screen.getByRole('button', { name: en.analysisChrome.settings }));
    fireEvent.click(screen.getByRole('button', { name: names.modified }));
    expect(run.mock.lastCall?.[1].normalization).toBe('modified');
    expect(screen.getByRole('status')).toBe(plot);
    expect(plot.textContent).toContain(names.ordinary);
    await act(async () => finish(result));
    expect(screen.getByRole('status')).toBe(plot);
    expect(plot.textContent).toContain(names.modified);
});

it('exports signed imaginary values, singular p values and extrapolation flags', () => {
    const csv = csvFromRows(resultColumns(en), resultRows(result));
    expect(csv.split('\n').slice(1)).toEqual([
        'Film,450,1,-0.05,1.5,-0.01,true', 'Film,455,0,0,,,false',
    ]);
});

it('uses the ECharts text formatter for material names in the tooltip', () => {
    const film = { ...result.series[0]!, name: 'Film <A> & <B>' };
    const option = tiltedChart({
        result: { ...result, series: [film] }, component: 're', title: '', lambdaAxis: 'λ',
        c: getPalette('Light'), colors: { s: '#004400', p: '#004488' }, bands: [],
    });
    expect(option.series).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Film <A> & <B> · s' })]));
    expect(option.tooltip).not.toHaveProperty('formatter');
});
