import { createElement as h, type ComponentProps, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign, type SavedDesign } from '../../../../utils/io/newDesign.js';
import { initCatalogs, notifyCatalogsChanged } from '../../../../utils/materials/catalogManager.js';
import { newBlock } from '../../../../utils/report/blocks.js';
import { useChipPlan } from '../../dataExchange/processSimulator/useChipPlan.js';
import { reportSession } from '../../information/report/sessionState.js';
import { useReportWindow } from '../../information/report/useReportWindow.js';
import { useWindowProgress } from '../../windowProgress.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { MonitorWorksheet } from './MonitorWorksheet.js';
import { monitorWorksheetSession } from './sessionState.js';

vi.mock('./WorksheetChart.js', () => ({
    WorksheetChart: ({ rows }: { rows: { material: string }[] }) =>
        h('div', { 'data-testid': 'worksheet-chart', 'data-materials': rows.map(row => row.material).join(',') }),
}));

afterEach(() => {
    cleanup();
    monitorWorksheetSession.reset();
    reportSession.reset();
    vi.unstubAllGlobals();
});

const design = {
    ...makeDefaultDesign(), surfaceMode: 'back_only',
    frontLayers: [{ material: 'TiO2', thickness: 50 }, { material: 'MgF2', thickness: 95 }],
    backLayers: [{ material: 'Ta2O5', thickness: 70 }, { material: 'HfO2', thickness: 80 }],
};

type OnDesignChange = NonNullable<ComponentProps<typeof DesignProvider>['onDesignChange']>;

function withDesign(current: SavedDesign, children: ReactNode, onDesignChange: OnDesignChange = vi.fn()) {
    const state = { designs: { [current.id]: current }, activeDesignId: current.id };
    return h(DesignProvider, { ...state, onDesignChange, getDesignState: () => state }, children);
}

function worksheet(current: SavedDesign, onDesignChange?: OnDesignChange) {
    return withDesign(current, h(MonitorWorksheet, { c: getPalette('Charcoal'), t: en }), onDesignChange);
}

type Request = { design: SavedDesign; options: { chipByStep: number[]; lambdaByStep?: number[] | null } };

function reply({ design, options }: Request) {
    const rows = [...design.frontLayers].reverse().map((layer, index) => ({
        step: index + 1, onChip: index + 1, chip: options.chipByStep[index],
        lambda: options.lambdaByStep?.[index] ?? 550, material: layer.material,
    }));
    return { rows, chips: [], xEnd: 100 };
}

function stubAnalysis(clipboard?: Pick<Clipboard, 'writeText'>) {
    const evaluate = vi.fn<(_operation: string, request: Request) => Promise<unknown>>(
        async (_operation, request) => reply(request));
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate, clipboard });
    return evaluate;
}

const button = (name: string) => screen.getByRole('button', { name });

it('acknowledges copying a detached worksheet only after the desktop write completes', async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    stubAnalysis({ writeText });
    const frame = document.body.appendChild(document.createElement('iframe'));
    try {
        const doc = frame.contentDocument!;
        const child = within(doc.body);
        render(worksheet(design), { container: doc.body.appendChild(doc.createElement('div')) });
        await child.findByText('MgF2');
        fireEvent.click(child.getByRole('button', { name: en.dataTable.export }));
        fireEvent.click(child.getByRole('button', { name: en.monitorWorksheet.copyTable }));
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining('MgF2'));
        expect(child.queryByText(en.dataTable.csvCopied)).toBeNull();
        await act(async () => finish());
        expect(child.getByText(en.dataTable.csvCopied)).toBeTruthy();
    } finally {
        frame.remove();
    }
});

it.each(['unavailable', 'denied'])('reports %s clipboard access when copying the worksheet', async reason => {
    stubAnalysis(reason === 'denied' ? { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } : undefined);
    render(worksheet(design));
    await screen.findByText('MgF2');
    fireEvent.click(button(en.dataTable.export));
    fireEvent.click(button(en.monitorWorksheet.copyTable));
    expect(await screen.findByText(en.dataTable.saveFailed)).toBeTruthy();
    expect(screen.queryByText(en.dataTable.csvCopied)).toBeNull();
});

it('keeps the worksheet visible and locks its results until the new coating is ready', async () => {
    const evaluate = stubAnalysis();
    const onDesignChange = vi.fn();
    const view = render(worksheet(design, onDesignChange));
    await screen.findByText('MgF2');
    expect(screen.getByRole('group', { name: en.eField.side }).contains(button('Front'))).toBe(true);
    expect(button('Front').getAttribute('aria-pressed')).toBe('true');

    let finish!: () => void;
    evaluate.mockImplementationOnce((_operation, request) => new Promise(resolve => {
        finish = () => resolve(reply(request));
    }));

    fireEvent.click(button('Back'));
    expect(button('Back').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('MgF2').closest('[inert]')).toBeTruthy();
    expect(screen.getByTestId('worksheet-chart').getAttribute('data-materials')).toBe('MgF2,TiO2');
    expect(button(en.dataTable.export)).toHaveProperty('disabled', true);
    const requested = evaluate.mock.lastCall?.[1].design;
    expect(requested?.frontLayers).toEqual([...design.backLayers].reverse());
    expect(requested?.surfaceMode).toBe('back_only');
    expect(onDesignChange).not.toHaveBeenCalled();

    await act(async () => finish());
    expect(screen.getByText('Ta2O5')).toBeTruthy();
    expect(screen.queryByText('MgF2')).toBeNull();
    expect(screen.getByTestId('worksheet-chart').getAttribute('data-materials')).toBe('Ta2O5,HfO2');
    expect(button(en.dataTable.export)).toHaveProperty('disabled', false);
    view.rerender(worksheet({ ...design, surfaceMode: 'front_only' }, onDesignChange));
    expect(button('Back').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Ta2O5')).toBeTruthy();
});

it('uses the side with layers and greys out both choices on a bare substrate', async () => {
    const evaluate = stubAnalysis();
    const backOnly = { ...design, surfaceMode: 'front_only', frontLayers: [] };
    const view = render(worksheet(backOnly));
    await screen.findByText('Ta2O5');
    expect(button('Front')).toHaveProperty('disabled', true);
    expect(button('Back').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Back'));

    view.rerender(worksheet({ ...design, backLayers: [] }));
    await screen.findByText('MgF2');
    expect(button('Back')).toHaveProperty('disabled', true);
    expect(button('Front').getAttribute('aria-pressed')).toBe('true');

    evaluate.mockClear();
    view.rerender(worksheet({ ...backOnly, backLayers: [] }));
    expect(button('Front')).toHaveProperty('disabled', true);
    expect(button('Back')).toHaveProperty('disabled', true);
    expect(screen.getByText(en.monitorWorksheet.noLayers)).toBeTruthy();
    expect(evaluate).not.toHaveBeenCalled();
});

it('shares chip assignments for the same coating and applies Auto λ to the side that started it', async () => {
    const evaluate = stubAnalysis();
    render(worksheet(design));
    await screen.findByText('MgF2');

    const { result: front } = renderHook(() => useChipPlan(design, 'front', true));
    const { result: back } = renderHook(() => useChipPlan(design, 'back', true));
    await act(async () => front.current.setChipForStep(0, 4));
    expect(evaluate.mock.lastCall?.[1].options.chipByStep).toEqual([4, 1]);
    expect(back.current.plan?.chipByStep).toEqual([1, 1]);

    let finish!: () => void;
    evaluate.mockImplementationOnce((operation, request) => new Promise(resolve => {
        expect(operation).toBe('autoChipLambdas');
        expect(request.design.frontLayers).toEqual(design.frontLayers);
        finish = () => resolve({ lambdas: [610, 620] });
    }));
    fireEvent.click(button(en.monitorWorksheet.autoLambda));
    fireEvent.click(button('Back'));
    await screen.findByText('Ta2O5');
    expect(evaluate.mock.lastCall?.[1].options.chipByStep).toEqual([1, 1]);
    await act(async () => finish());
    expect(button(en.monitorWorksheet.resetPlan)).toHaveProperty('disabled', true);

    fireEvent.click(button('Front'));
    await screen.findByText('MgF2');
    expect(evaluate.mock.lastCall?.[1].options).toMatchObject({
        chipByStep: [4, 1], lambdaByStep: [610, 620],
    });
});

it('reports an active Auto λ search and defers the updated view while hidden', async () => {
    const evaluate = stubAnalysis();
    const copyId = 'auto-wavelength-title';
    function TitleProgress() {
        return h('span', { 'data-testid': 'title-progress' }, useWindowProgress(copyId) ?? 'idle');
    }
    const title = () => screen.getByTestId('title-progress').textContent;
    const pane = (visible: boolean) => h(WindowCopyProvider, { copyId },
        h(WindowVisibilityProvider, { visible }, worksheet(design)), h(TitleProgress));
    const view = render(pane(true));
    await screen.findByText('MgF2');

    let finish!: () => void;
    evaluate.mockImplementationOnce(operation => new Promise(resolve => {
        expect(operation).toBe('autoChipLambdas');
        finish = () => resolve({ lambdas: [610, 610] });
    }));
    fireEvent.click(button(en.monitorWorksheet.autoLambda));
    expect(title()).toBe('running');

    view.rerender(pane(false));
    await act(async () => finish());
    expect(title()).toBe('idle');
    expect(monitorWorksheetSession.peek(design).plans.front.lambdaByStep).toEqual([610, 610]);
    expect(evaluate).toHaveBeenCalledTimes(2);

    view.rerender(pane(true));
    await waitFor(() => expect(evaluate).toHaveBeenCalledTimes(3));
    expect(evaluate.mock.lastCall?.[1].options.lambdaByStep).toEqual([610, 610]);
});

it('prints the selected coating and its plan in the Report', async () => {
    const evaluate = stubAnalysis();
    reportSession.write(null, { blocks: [newBlock('worksheet')] });
    const { result } = renderHook(() => useReportWindow({ t: en }), {
        wrapper: ({ children }) => withDesign(design, children),
    });
    await waitFor(() => expect(result.current.html).toContain('Front coating'));

    act(() => {
        monitorWorksheetSession.write(design, {
            side: 'back',
            plans: {
                front: { chipByStep: [5, 1], lambdaByStep: [610, 620] },
                back: { chipByStep: [1, 2], lambdaByStep: [450, 460] },
            },
        });
    });
    await waitFor(() => expect(result.current.html).toContain('Back coating'));
    expect(evaluate.mock.lastCall?.[1].options).toMatchObject({
        chipByStep: [1, 2], lambdaByStep: [450, 460],
    });
    expect(result.current.html).toContain('Ta2O5');
});

it('locks export and table editing while conditions change on the same side', async () => {
    const evaluate = stubAnalysis();
    render(worksheet(design));
    await screen.findByText('MgF2');
    const exportButton = () => button(en.dataTable.export);
    expect(exportButton()).toHaveProperty('disabled', false);

    let finish!: () => void;
    evaluate.mockImplementationOnce((_operation, request) => new Promise(resolve => {
        finish = () => resolve(reply(request));
    }));
    act(() => monitorWorksheetSession.write(design, { char: 'R' }));
    expect(exportButton()).toHaveProperty('disabled', true);
    expect(screen.getByText('MgF2').closest('[inert]')).toBeTruthy();
    await act(async () => finish());
    expect(exportButton()).toHaveProperty('disabled', false);
});

it('preserves Reset plan when a previous Auto λ result arrives', async () => {
    const evaluate = stubAnalysis();
    monitorWorksheetSession.write(design, { plans: {
        front: { chipByStep: [3, 3], lambdaByStep: [625, 625] }, back: { chipByStep: null, lambdaByStep: null },
    } });
    render(worksheet(design));
    await screen.findByText('MgF2');
    let finish!: () => void;
    evaluate.mockImplementationOnce(operation => new Promise(resolve => {
        expect(operation).toBe('autoChipLambdas');
        finish = () => resolve({ lambdas: [610, 610] });
    }));
    fireEvent.click(button(en.monitorWorksheet.autoLambda));
    fireEvent.click(button(en.monitorWorksheet.resetPlan));
    await act(async () => finish());
    expect(button(en.monitorWorksheet.resetPlan)).toHaveProperty('disabled', true);
    expect(monitorWorksheetSession.peek(design).plans.front).toEqual({ chipByStep: null, lambdaByStep: null });
});

it('refreshes witness glass edited under the same catalog ID', async () => {
    const install = (n: number) => initCatalogs({ lab: { id: 'lab', name: 'Lab', source: 'user',
        materials: { Chip: { id: 'Chip', name: 'Chip', formulaNum: -1, tabData: [[400, n, 0], [800, n, 0]] } } } });
    try {
        install(1.5);
        monitorWorksheetSession.write(design, { chipMaterial: 'lab:Chip' });
        const evaluate = stubAnalysis();
        render(worksheet(design));
        await screen.findByText('MgF2');
        expect(evaluate).toHaveBeenCalledTimes(1);

        await act(async () => { install(1.7); notifyCatalogsChanged(); });
        expect(evaluate).toHaveBeenCalledTimes(2);
        expect(evaluate.mock.lastCall?.[1].design.materials?.['lab:Chip']).toMatchObject({ tabData: [[400, 1.7, 0], [800, 1.7, 0]] });
    } finally { initCatalogs({}); }
});
