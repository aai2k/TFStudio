import { useState, type ContextType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { AnalysisSettingsProvider } from '../../../../state/AnalysisSettingsContext.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { drawChart } from '../../../ui/plotSurface.js';
import { ChartPanel } from './ChartPanel.js';
import { OpticalEvaluation } from './OpticalEvaluation.js';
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
    vi.clearAllMocks();
    vi.unstubAllGlobals();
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

function switchingDesigns() {
    const replies: ((value: unknown) => void)[] = [];
    vi.stubGlobal('electronAPI', { analysisEvaluate: () => new Promise(resolve => replies.push(resolve)) });
    vi.stubGlobal('echarts', {});
    const plot = (id: string) => {
        const design = { ...makeDefaultDesign(id, id), frontLayers: [{ id, material: 'builtin:SiO2', thickness: 100 }] };
        const value = { design, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}><OpticalEvaluation c={getPalette()} t={en}/></DesignContext.Provider>;
    };
    const answer = (index: number, R: number[]) => act(async () => {
        replies[index]!([{ lambda: [400, 800], series: [{ theta: 0, R }] }]);
    });
    const view = render(plot('a'));
    return { answer, switchTo: (id: string) => view.rerender(plot(id)) };
}

it('draws the selected spectrum without first drawing an empty chart or retaining the old curve', async () => {
    const { answer, switchTo } = switchingDesigns();
    await answer(0, [.2, .3]);
    const old = vi.mocked(drawChart).mock.lastCall![0]!;
    vi.mocked(drawChart).mockClear();
    switchTo('b');
    expect(old.isConnected).toBe(false);
    expect(drawChart).not.toHaveBeenCalled();
    await answer(1, [.8, .9]);
    expect(vi.mocked(drawChart).mock.lastCall![2].series).toMatchObject([{ data: [[400, 80], [800, 90]] }]);
});

it('keeps the row count and buttons steady without allowing actions on the previous design', async () => {
    const { answer, switchTo } = switchingDesigns();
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
    expect(cells[1]!.textContent).toBe('');
    for (const button of [measure, csv]) {
        expect(button).toHaveProperty('disabled', true);
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    await answer(1, [.8, .9]);
    expect(screen.getByRole('table')).toBe(table);
    expect(cells[1]!.textContent).toContain('80');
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
