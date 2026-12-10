import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { drawChart } from '../../components/ui/plotSurface.js';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { makeCoatingEntry } from '../../utils/coatingLibrary/entryModel.js';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';
import { coatingSources, projectCoatingSource, type CoatingSource } from './coatingSources.js';
import { CoatingStackPreview, type CoatingPreviewDestination } from './coatingStackPreview.js';

vi.mock('../../components/ui/plotSurface.js', () => ({ drawChart: vi.fn(), useChartTeardown: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const c = getPalette();
const sample = makeDefaultDesign('Receiving design', 'receiving');
const form = (source?: CoatingSource, destination?: CoatingPreviewDestination) =>
    <CoatingStackPreview source={source} c={c} t={en} destination={destination}/>;
const spectrum = [{ lambda: [450, 700], series: [{ R: [.04, .05], T: [.95, .95], A: [.01, 0] }] }];

it('shows a rear stack in substrate-first order and evaluates the actual films on the receiving substrate', async () => {
    const design = {
        ...makeDefaultDesign('Mirror'), surfaceMode: 'both_independent',
        referenceWavelength: 1064,
        substrate: { material: 'SiO2', thickness: 2 },
        frontLayers: [{ material: 'TiO2', thickness: 40 }],
        backLayers: [{ material: 'custom:Film', thickness: 72.5 }, { material: 'MgF2', thickness: 105 }],
        materials: { 'custom:Film': { name: 'Dense film', formulaNum: -1, tabData: [[450, 1.8, 0], [700, 1.7, 0]] } },
    };
    const source = projectCoatingSource(sample, { id: 'project/abc', name: 'Mirror', folderPath: 'Optics/A' }, 'back', design);
    const evaluate = vi.fn(async () => spectrum);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(form(source));

    expect(screen.getByRole('heading', { name: 'Mirror' })).toBeTruthy();
    expect(screen.getByText('Optics/A · Rear face')).toBeTruthy();
    expect(screen.getByText('λ₀ · 1064 nm')).toBeTruthy();
    const rows = within(screen.getByRole('table', { name: en.coatingLibrary.stackHeading })).getAllByRole('row');
    expect(rows.map(row => row.textContent)).toEqual([
        '#Materiald (nm)', 'Substrate · BK7 (Schott)', '1Dense film72.50', '2MgF2105.00',
        'Incident medium · Air', 'Total thickness177.50 nm',
    ]);

    expect(await screen.findByRole('img', { name: en.coatingLibrary.previewHeading })).toBeTruthy();
    expect(evaluate).toHaveBeenCalledExactlyOnceWith('opticalSpectra', expect.objectContaining({
        designs: [expect.objectContaining({ substrate: sample.substrate, frontLayers: source.design.frontLayers, backLayers: [] })],
        evalModes: ['front'], params: expect.objectContaining({ lambdaStart: 450, lambdaEnd: 700, thetas: [0] }),
    }));
    expect(drawChart).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({
        series: expect.arrayContaining([expect.objectContaining({ name: 'R', data: [[450, 4], [700, 5]] })]),
    }));
});

it('plots library design bands at the specified incidence and switches to visible at normal incidence', async () => {
    const sampleWithTable = { ...sample, substrate: { material: 'custom:Receiver', thickness: 1 }, materials: {
        'custom:Receiver': { name: 'Receiver', formulaNum: -1, tabData: [[470, 1.8, 0], [1700, 1.7, 0]] },
    } };
    const entry = makeCoatingEntry({ name: 'IR design', bands: [[1050, 1100], [1500, 1600]], preview: [1000, 1800],
        aoi: 45, polarization: 's', layers: [{ material: 'SiO2', thickness: 100 }] });
    const source = coatingSources(sampleWithTable, [entry], [], []).find(candidate => candidate.libraryEntry === entry)!;
    const evaluate = vi.fn(async () => [{ lambda: [1000, 1700], series: [{ ...spectrum[0]!.series[0],
        Rs: [.1, .2], Rp: [.01, .02], Ts: [.9, .8], Tp: [.99, .98],
    }] }]);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(form(source));

    expect(screen.getByRole('button', { name: en.coatingChooser.designBands }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(en.coatingChooser.partialCoverage('1000–1700 nm'))).toBeTruthy();
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(evaluate).toHaveBeenLastCalledWith('opticalSpectra', expect.objectContaining({
        params: expect.objectContaining({ lambdaStart: 1000, lambdaEnd: 1700, thetas: [45] }),
    }));
    expect(drawChart).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({
        title: expect.objectContaining({ text: en.coatingLibrary.previewAt(45, 's') }),
        series: expect.arrayContaining([expect.objectContaining({ name: 'Rs', data: [[1000, 10], [1700, 20]] }),
            expect.objectContaining({ markArea: expect.objectContaining({ data: [expect.any(Array), expect.any(Array)] }) })]),
    }));

    fireEvent.click(screen.getByRole('button', { name: en.coatingChooser.visibleNormal }));
    expect(await screen.findByText(en.coatingChooser.partialCoverage('470–780 nm'))).toBeTruthy();
    await waitFor(() => expect(evaluate).toHaveBeenLastCalledWith('opticalSpectra', expect.objectContaining({
        params: expect.objectContaining({ lambdaStart: 470, lambdaEnd: 780, thetas: [0] }),
    })));
    expect(await screen.findByRole('img')).toBeTruthy();
});

it('reports when the bands have no receiving material coverage and evaluates only a supported view', async () => {
    const entry = makeCoatingEntry({ name: 'Infrared design', band: [1100, 1600], layers: [{ material: 'TiO2', thickness: 40 }] });
    const source = coatingSources(sample, [entry], [], []).find(candidate => candidate.libraryEntry === entry)!;
    const evaluate = vi.fn(async () => spectrum);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(form(source));
    expect(screen.getByRole('status').textContent).toBe(en.coatingChooser.noCoverage);
    expect(evaluate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: en.coatingChooser.visibleNormal }));
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledExactlyOnceWith('opticalSpectra', expect.objectContaining({
        params: expect.objectContaining({ lambdaStart: 380, lambdaEnd: 780, thetas: [0] }),
    }));
});

it('uses the destination exterior and matched absorber without changing the staged stack', async () => {
    const [source] = coatingSources(sample, [], [], []);
    const evaluate = vi.fn(async () => spectrum);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(form(source, { exterior: 'H2O', blackBacking: true }));

    expect(screen.getByText(en.coatingChooser.matchedBacking, { exact: false }).textContent).toContain('H2O');
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledExactlyOnceWith('opticalSpectra', expect.objectContaining({
        designs: [expect.objectContaining({ incidentMedium: 'H2O', exitMedium: 'H2O', substrate: { material: 'H2O', thickness: 1 } })],
    }));
    expect(vi.mocked(drawChart).mock.lastCall?.[2]?.series).toEqual([expect.objectContaining({ name: 'R' })]);
    expect(source!.design.incidentMedium).toBe('Air');
    expect(source!.design.substrate).toBe(sample.substrate);
});

it('keeps the plotted stack together through rapid face changes and clears it on a failed calculation', async () => {
    const [front, back, bare] = coatingSources({ ...sample, surfaceMode: 'both_independent',
        backLayers: [{ material: 'SiO2', thickness: 125 }] }, [], [], []);
    const replies: Array<(value: unknown) => void> = [];
    const evaluate = vi.fn(() => new Promise(resolve => replies.push(resolve)));
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const view = render(form(bare));

    expect(screen.getByRole('heading', { name: en.coatingAppearance.bare })).toBeTruthy();
    expect(screen.getByText('0.00 nm')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledWith('opticalSpectra', expect.objectContaining({
        designs: [expect.objectContaining({ frontLayers: [] })],
    }));
    await act(async () => replies[0]!(spectrum));
    const plot = screen.getByRole('img');
    const firstDraws = vi.mocked(drawChart).mock.calls.length;

    view.rerender(form(front));
    expect(screen.getByRole('img')).toBe(plot);
    expect(screen.getByRole('status').textContent).toBe(en.analysisEvaluation.computing);
    view.rerender(form(back));
    await act(async () => replies[1]!(spectrum));
    expect(screen.getByRole('heading', { name: en.coatingAppearance.bare })).toBeTruthy();
    expect(screen.getByText('0.00 nm')).toBeTruthy();
    expect(drawChart).toHaveBeenCalledTimes(firstDraws);
    await act(async () => replies[2]!([{ lambda: [450, 700], series: [{ R: [.25, .75], T: [.75, .25], A: [0, 0] }] }]));
    expect(screen.getByRole('img')).toBe(plot);
    expect(screen.getByText(en.coatingAppearance.rearFace)).toBeTruthy();
    expect(screen.getByText('125.00 nm')).toBeTruthy();
    expect(drawChart).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({
        animation: false, series: expect.arrayContaining([expect.objectContaining({ name: 'R', data: [[450, 25], [700, 75]] })]),
    }));
    view.rerender(form(front));
    await act(async () => replies[3]!([]));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(en.coatingAppearance.frontFace)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(en.spectrumExchange.previewErrors.evaluation);
});

it('leaves the worker idle until a source with resolved materials is staged', () => {
    const evaluate = vi.fn();
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const view = render(form());
    expect(screen.getByRole('status').textContent).toBe(en.coatingLibrary.selectHint);
    view.rerender(form({ id: 'front', kind: 'front', name: sample.name, design: {
        ...sample, frontLayers: [{ material: 'custom:Missing', thickness: 65 }],
    } }));
    expect(screen.getByRole('status').textContent).toBe(en.coatingLibrary.noPreview);
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(evaluate).not.toHaveBeenCalled();
});
