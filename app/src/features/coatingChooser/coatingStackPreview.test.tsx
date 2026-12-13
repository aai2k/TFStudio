import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { drawChart } from '../../components/ui/plotSurface.js';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { BUILTIN_COATINGS } from '../../utils/coatingLibrary/builtin/index.js';
import { makeCoatingEntry } from '../../utils/coatingLibrary/entryModel.js';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';
import { CoatingDesignChooser } from './CoatingDesignChooser.js';
import { coatingSources, projectCoatingSource, type CoatingSource } from './coatingSources.js';
import { CoatingStackPreview, type CoatingPreviewDestination } from './coatingStackPreview.js';
import { projectCoatingBrowser } from './projectCoatingBrowser.js';

vi.mock('../../components/ui/plotSurface.js', () => ({ drawChart: vi.fn(), useChartTeardown: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const c = getPalette();
const sample = makeDefaultDesign('Receiving design', 'receiving');
const form = (source?: CoatingSource, destination?: CoatingPreviewDestination) =>
    <CoatingStackPreview source={source} c={c} t={en} destination={destination}/>;
const spectrum = [{ lambda: [450, 700], series: [{ R: [.04, .05], T: [.95, .95], A: [.01, 0] }] }];

function builtIn(id: string) {
    const entry = BUILTIN_COATINGS.find(candidate => candidate.id === id)!;
    return coatingSources(sample, [entry], [], []).find(candidate => candidate.libraryEntry === entry)!;
}

it('previews the original LWIR germanium data without replacing the BK7 part', async () => {
    const source = builtIn('ar-lwir-8-12um-ge-zns-germanium-6l');
    const evaluate = vi.fn(async () => [{ ...spectrum[0], lambda: [7000, 13000] }]);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; };
    const catalog = { sources: [source], getSource: () => source, projectBrowser: projectCoatingBrowser(null),
        loadLibrary: vi.fn(), importTfs: vi.fn(), libraryLoading: false, error: null };
    const apply = vi.fn();
    render(<CoatingDesignChooser c={c} t={en} catalog={catalog} initialId={source.id} onApply={apply} onCancel={vi.fn()}/>);
    const w = en.coatingChooser;
    const part = screen.getByRole('button', { name: w.partPreview('BK7 (Schott)'), pressed: true });
    expect(screen.getByText(en.materialRange.materialLine('BK7 (Schott)', 310, 2500))).toBeTruthy();
    expect(evaluate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: w.libraryPreview('Ge (crystal, 293 K)') }));
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(screen.getByText(w.applyLayersOnly)).toBeTruthy();
    expect(screen.getByText('Substrate · Ge (crystal, 293 K)')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledExactlyOnceWith('opticalSpectra', expect.objectContaining({
        designs: [expect.objectContaining({ substrate: { material: 'rii:Ge-Li', thickness: 1 },
            materials: expect.objectContaining({ 'rii:Ge-Li': expect.objectContaining({ lambdaMin: 1.9, lambdaMax: 18 }) }) })],
        params: expect.objectContaining({ lambdaStart: 7000, lambdaEnd: 13000 }),
    }));
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: en.coatingLibrary.apply }));
    expect(apply).toHaveBeenCalledExactlyOnceWith(source);
    expect(source.design.substrate).toBe(sample.substrate);

    fireEvent.click(part);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Substrate · BK7 (Schott)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: w.visibleNormal }));
    expect(screen.getByText(en.materialRange.materialLine('Ge (crystal, 293 K)', 1900, 18000))).toBeTruthy();
    expect(evaluate).toHaveBeenCalledTimes(1);
});

it('rejects a preview that covers only the margin of a MWIR design and still allows a visible plot', async () => {
    const source = builtIn('ar-mwir-3-5um-mgf2-sapphire-1l');
    const substrate = { material: 'custom:Part', thickness: 1 };
    const design = { ...source.design, substrate, materials: {
        'custom:Part': { name: 'Glass', formulaNum: -1, tabData: [[350, 1.5, 0], [2700, 1.4, 0]] },
    } };
    const evaluate = vi.fn(async () => spectrum);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(form({ ...source, design }));
    expect(screen.getByText(en.materialRange.materialLine('Glass', 350, 2700))).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(en.coatingChooser.noCoverage);
    expect(evaluate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: en.coatingChooser.visibleNormal }));
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledExactlyOnceWith('opticalSpectra', expect.objectContaining({
        params: expect.objectContaining({ lambdaStart: 380, lambdaEnd: 780 }),
    }));
});

it('names fully missed bands and treats legacy and catalog names for BK7 as the same part', async () => {
    const entry = makeCoatingEntry({ name: 'Dual band', bands: [[400, 700], [3000, 5000]], layers: [{ material: 'MgF2', thickness: 40 }] });
    const source = coatingSources(sample, [entry], [], []).find(candidate => candidate.libraryEntry === entry)!;
    vi.stubGlobal('electronAPI', { analysisEvaluate: vi.fn(async () => spectrum) });
    render(form(source));
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(screen.getByText(en.coatingChooser.missingBands('3000–5000 nm'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: en.coatingChooser.libraryPreview('BK7 (Schott)') })).toBeNull();
});

it('keeps the original medium and spectrum through rerenders when comparing with a matched black backing', async () => {
    const entry = makeCoatingEntry({ name: 'Window', layers: [{ material: 'MgF2', thickness: 100 }] });
    const source = coatingSources(sample, [], [entry], []).find(candidate => candidate.libraryEntry === entry)!;
    const evaluate = vi.fn(async () => spectrum);
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    const renderPreview = () => form(source, { exterior: 'H2O', blackBacking: true });
    const view = render(renderPreview());
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(vi.mocked(drawChart).mock.lastCall?.[2]?.series).toContainEqual(expect.objectContaining({ name: 'R' }));
    fireEvent.click(screen.getByRole('button', { name: en.coatingChooser.libraryPreview('Air → BK7 (Schott)') }));
    expect(await screen.findByText('Substrate · BK7 (Schott)')).toBeTruthy();
    view.rerender(renderPreview());
    expect(screen.getByRole('img')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate).toHaveBeenLastCalledWith('opticalSpectra', expect.objectContaining({
        designs: [expect.objectContaining({ incidentMedium: 'builtin:Air', substrate: { material: 'builtin:BK7', thickness: 1 } })],
    }));
    expect(vi.mocked(drawChart).mock.lastCall?.[2]?.series).toContainEqual(expect.objectContaining({ name: 'T' }));
});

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
