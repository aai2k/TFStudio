import { useState, type ContextType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
