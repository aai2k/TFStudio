import { useState, type ContextType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { AnalysisSettingsProvider } from '../../../../state/AnalysisSettingsContext.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { OPTIMIZATION_PREVIEW_MS } from '../../../../state/useLiveDesign.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { drawChart } from '../../../ui/plotSurface.js';
import { ChartPanel } from './ChartPanel.js';
import { OpticalEvaluation } from './OpticalEvaluation.js';
import { environmentChoiceSession } from '../chrome/environmentChoice.js';
import { ControlRow } from '../chrome/layout.js';
import { CurveToggleGroup } from '../chrome/controls.js';

vi.mock('../../../ui/plotSurface.js', () => ({ drawChart: vi.fn(), useChartTeardown: vi.fn() }));
vi.mock('./BandReadout.js', () => ({ BandReadout: () => null }));

function Plot({ editMode = false }) {
    const [measure, setMeasure] = useState(false);
    return <ChartPanel t={en} oe={en.opticalEval} c={getPalette()} measure={measure} setMeasure={setMeasure}
        data={{ lambda: [400, 800], series: [] }} lamRange={{ min: 400, max: 800 }} spectralUnit="nm"
        design={{}} spectrumViews={[]} rangeMaterials={[]} showMaterialBands showCurves={{}} showTargets={false} targets={[]}
        editMode={editMode} onCreateTarget={vi.fn()} onEditTarget={vi.fn()} onDeleteTarget={vi.fn()}/>;
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

it.each([true, false])('redraws only for a new spectrum or edited targets with live updates %s', async liveUpdate => {
    vi.useFakeTimers();
    vi.stubGlobal('echarts', {});
    const replies: ((value: unknown) => void)[] = [];
    vi.stubGlobal('electronAPI', { analysisEvaluate: () => new Promise(resolve => replies.push(resolve)) });
    const base = { ...makeDefaultDesign(), environments: [{ id: 'base' }, { id: 'wet', name: 'Wet' }] };
    environmentChoiceSession.write(base, { choice: 'all' }, 'oe-preview');
    const targets = [{ id: 'target', type: 'R', enabled: true, lambdaStart: 550, target: 0.1 }];
    const plot = (thickness: number, meritOperands = targets) => {
        const design = { ...base, meritOperands, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }] };
        const value = { design, isOptimizing: true, liveUpdate, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId="oe-preview"><OpticalEvaluation c={getPalette()} t={en}/></WindowCopyProvider>
        </DesignContext.Provider>;
    };
    const answer = (index: number, R: number[]) => act(async () => {
        replies[index]!(base.environments.map(() => ({ lambda: [400, 800], series: [{ theta: 0, R }] })));
    });
    const option = () => vi.mocked(drawChart).mock.lastCall![2];
    const view = render(plot(100));
    await answer(0, [.2, .3]);
    const first = option();
    for (let thickness = 101; thickness <= 105; thickness++) view.rerender(plot(thickness));
    expect(replies).toHaveLength(1);
    expect(option()).toBe(first);
    act(() => vi.advanceTimersByTime(OPTIMIZATION_PREVIEW_MS));
    expect(replies).toHaveLength(liveUpdate ? 2 : 1);
    expect(option()).toBe(first);
    if (liveUpdate) {
        await answer(1, [.8, .9]);
        expect(option().series).toContainEqual(expect.objectContaining({ data: [[400, 80], [800, 90]] }));
    }
    view.rerender(plot(105, [{ ...targets[0]!, target: 0.4 }]));
    expect(option().series).toContainEqual(expect.objectContaining({
        data: [expect.objectContaining({ operandId: 'target', value: [550, 40] })],
    }));
});

it('keeps the curve labels unselectable in WebKit while the switches still work', () => {
    const c = getPalette();
    const toggle = vi.fn();
    const controls = <ControlRow c={c}>
        <CurveToggleGroup c={c} quantity="T" color="#0099ff" active={{}} onToggle={toggle}
            members={[{ pol: 'avg', key: 'Tavg' }]} labels={{ avg: 'avg' }}/>
    </ControlRow>;
    // jsdom aliases both spellings, while WebKitGTK only reads the prefixed one.
    expect(renderToStaticMarkup(controls)).toContain('-webkit-user-select:none');
    render(controls);
    expect(screen.getByRole('group', { name: 'T' }).parentElement!.style.userSelect).toBe('none');
    fireEvent.click(screen.getByRole('button', { name: 'avg' }));
    expect(toggle).toHaveBeenCalledWith('Tavg');
});

it('hides only the material shading and label, and saves and restores that choice', async () => {
    const film = { name: 'Film', formulaNum: -1, tabData: [[500, 1.6, 0], [900, 1.5, 0]] };
    const design = { ...makeDefaultDesign(), materials: { 'lab:Film': film },
        frontLayers: [{ id: 'film', material: 'lab:Film', thickness: 100 }] };
    const value = { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
    const analysisEvaluate = vi.fn().mockResolvedValue([{ lambda: [400, 800], series: [{ theta: 0, R: [.2, .3] }] }]);
    const saveAnalysisSettings = vi.fn().mockResolvedValue({ success: true });
    vi.stubGlobal('electronAPI', { analysisEvaluate, saveAnalysisSettings });
    vi.stubGlobal('echarts', {});
    render(<AnalysisSettingsProvider initial={{}}>
        <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId="oe-material-bands">
                <OpticalEvaluation c={getPalette()} t={en}/>
            </WindowCopyProvider>
        </DesignContext.Provider>
    </AnalysisSettingsProvider>);
    const series = () => vi.mocked(drawChart).mock.lastCall?.[2].series;
    await waitFor(() => expect(series()).toHaveLength(2));
    const curve = expect.objectContaining({ data: [[400, 20], [800, 30]] });
    const band = expect.objectContaining({ markArea: expect.objectContaining({ data: [[
        expect.objectContaining({ xAxis: 400, name: en.materialRange.bandLabel('Film') }), { xAxis: 500 },
    ]] }) });
    expect(series()).toEqual([curve, band]);
    fireEvent.click(screen.getByRole('button', { name: en.analysisChrome.settings }));
    analysisEvaluate.mockClear();
    fireEvent.click(screen.getByRole('checkbox', { name: en.settings.analysis.savedFields.showMaterialBands }));
    expect(series()).toEqual([curve]);
    expect(screen.getByTitle(en.analysisChrome.notices)).toBeTruthy();
    expect(analysisEvaluate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(en.analysisChrome.saveDefaults));
    expect(saveAnalysisSettings.mock.lastCall?.[0]).toMatchObject({ opticalEvaluation: { booleans: { showMaterialBands: false } } });
    fireEvent.click(screen.getByText(en.analysisChrome.restoreDefaults));
    expect(series()).toEqual([curve, band]);
});

function switchingDesigns(copyId: string) {
    const replies: ((value: unknown) => void)[] = [];
    vi.stubGlobal('electronAPI', { analysisEvaluate: () => new Promise(resolve => replies.push(resolve)) });
    vi.stubGlobal('echarts', {});
    const plot = (id: string) => {
        const design = { ...makeDefaultDesign(id, id), frontLayers: [{ id, material: 'builtin:SiO2', thickness: 100 }] };
        const value = { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId={copyId}><OpticalEvaluation c={getPalette()} t={en}/></WindowCopyProvider>
        </DesignContext.Provider>;
    };
    const answer = (index: number, R: number[]) => act(async () => {
        replies[index]!([{ lambda: [400, 800], series: [{ theta: 0, R }] }]);
    });
    const view = render(plot('a'));
    const fail = (index: number) => act(async () => { replies[index]!(Promise.reject(new Error('Bad layer'))); });
    return { answer, fail, switchTo: (id: string) => view.rerender(plot(id)) };
}

it('keeps the plot in place and updates it only for the last selected design', async () => {
    const { answer, switchTo } = switchingDesigns('oe-rapid-switch');
    await answer(0, [.2, .3]);
    const old = vi.mocked(drawChart).mock.lastCall![0]!;
    vi.mocked(drawChart).mockClear();
    switchTo('b');
    expect(old.isConnected).toBe(true);
    expect(old.closest('[inert]')).toBeTruthy();
    switchTo('c');
    await answer(1, [.4, .5]);
    expect(drawChart).not.toHaveBeenCalled();
    await answer(2, [.8, .9]);
    expect(vi.mocked(drawChart).mock.lastCall![0]).toBe(old);
    expect(old.closest('[inert]')).toBeNull();
    expect(vi.mocked(drawChart).mock.lastCall![2].series).toMatchObject([{ data: [[400, 80], [800, 90]] }]);
});

it('keeps the target switch recognizable and named when its label collapses after Edit', async () => {
    let fit = () => {};
    vi.stubGlobal('ResizeObserver', class {
        constructor(private readonly callback: () => void) {}
        observe(element: HTMLElement) {
            if (element.dataset.compactLabel) fit = this.callback;
        }
        disconnect() {}
    });
    const { answer } = switchingDesigns('oe-toolbar');
    await answer(0, [.2, .3]);
    const oe = en.opticalEval;
    const targets = screen.getByTitle(oe.targetsTooltipOff);
    const edit = screen.getByTitle(oe.editTargetsTooltipOff);
    expect(targets.querySelector('svg[aria-hidden="true"] circle')).toBeTruthy();
    const row = targets.closest<HTMLElement>('.oe-controls')!;
    const actions = targets.parentElement!;
    const labels = [en.analysisChrome.settings, oe.editTargets, oe.targets].map(name => screen.getByText(name));
    const visible = () => labels.filter(label => !label.hasAttribute('data-collapsed'));
    const width = (el: Element, read: () => number) => {
        vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, read(), 24));
    };
    let available = 0;
    width(row, () => 20 + 8 * (row.childElementCount - 1) + 100 + available);
    width(actions, () => 100 + 50 * visible().length);
    for (const label of labels) width(label, () => 50);
    for (available of [150, 149.5, 95, 45, 50, 100, 150, 0]) {
        fit();
        expect(visible().map(label => label.textContent)).toEqual(
            labels.slice(3 - Math.floor(available / 50)).map(label => label.textContent));
    }
    // At 320 px the switches still fit together, but even the icons need a new row.
    for (const group of row.querySelectorAll('[role="group"]')) width(group, () => 88);
    width(row, () => 320);
    fit();
    expect(visible()).toEqual(labels);
    width(row, () => 420);
    fit();
    expect(visible()).toEqual([]);
    const settings = screen.getByRole('button', { name: en.analysisChrome.settings });
    fireEvent.click(settings);
    expect(settings.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(settings);
    expect(screen.getByRole('button', { name: oe.targets })).toBe(targets);
    expect(screen.getByRole('button', { name: oe.editTargets })).toBe(edit);
    fireEvent.click(edit);
    expect(edit.getAttribute('aria-pressed')).toBe('true');
    expect(targets.getAttribute('aria-pressed')).toBe('true');
});

it('drops both retained results on failure and recovers on the next switch', async () => {
    const { answer, fail, switchTo } = switchingDesigns('oe-failed-switch');
    await answer(0, [.2, .3]);
    fireEvent.click(screen.getByText(en.opticalEval.rowCount(2)));
    const table = screen.getByRole('table');
    switchTo('b');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
        await fail(1);
    } finally {
        log.mockRestore();
    }
    expect(screen.getByText('Bad layer')).toBeTruthy();
    expect(table.isConnected).toBe(false);
    expect(vi.mocked(drawChart).mock.lastCall![2].series).toHaveLength(0);
    expect(screen.getByRole('button', { name: en.opticalEval.export })).toHaveProperty('disabled', true);
    switchTo('c');
    await answer(2, [.8, .9]);
    expect(screen.getByRole('table').textContent).toContain('80');
    expect(screen.queryByText('Bad layer')).toBeNull();
});

it('keeps the row count and buttons steady without allowing actions on the previous design', async () => {
    const { answer, switchTo } = switchingDesigns('oe-open-table');
    const oe = en.opticalEval;
    await answer(0, [.2, .3]);
    const count = screen.getByText(oe.rowCount(2));
    const measure = screen.getByRole('button', { name: oe.measurement.measure });
    const csv = screen.getByRole('button', { name: oe.export });
    fireEvent.click(count);
    const table = screen.getByRole('table');
    const pane = table.parentElement!;
    const cells = table.querySelectorAll('td');
    expect(cells[1]!.textContent).not.toBe('');
    const height = pane.style.height;
    const appearance = () => [measure.style.opacity, measure.style.color, csv.style.opacity];
    const ready = appearance();
    switchTo('b');
    expect(count.textContent).toBe(oe.rowCount(2));
    expect(appearance()).toEqual(ready);
    expect(pane.isConnected).toBe(true);
    expect(pane.style.height).toBe(height);
    expect(screen.getByRole('table')).toBe(table);
    expect(cells[0]!.textContent).toContain('400');
    expect(cells[1]!.textContent).toContain('20');
    expect(table.closest('[inert]')).toBeTruthy();
    for (const button of [measure, csv]) {
        expect(button).toHaveProperty('disabled', true);
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    await answer(1, [.8, .9]);
    expect(screen.getByRole('table')).toBe(table);
    expect(cells[1]!.textContent).toContain('80');
    expect(table.closest('[inert]')).toBeNull();
    expect(appearance()).toEqual(ready);
    expect(csv).toHaveProperty('disabled', false);
    expect(measure).toHaveProperty('disabled', false);
});

it('allows wheel zoom without showing a hand for drag panning', () => {
    vi.stubGlobal('echarts', {});
    render(<Plot/>);
    expect(vi.mocked(drawChart).mock.lastCall?.[2].dataZoom).toMatchObject([{
        type: 'inside', zoomOnMouseWheel: true, moveOnMouseMove: false,
        cursorGrab: 'default', cursorGrabbing: 'default',
    }]);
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
