import { createElement as h } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../../state/useLiveDesign.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { wavelengthAngleMapSession } from './sessionState.js';
import { WavelengthAngleMap } from './WavelengthAngleMap.js';

vi.mock('../../../../state/useLiveDesign.js', async importOriginal => ({
    ...await importOriginal<typeof import('../../../../state/useLiveDesign.js')>(),
    useLiveDesign: vi.fn(),
}));

vi.mock('../plotEngine/charts.js', () => ({
    SurfaceChart: ({ result }: { result: { z: number[][] } | null }) =>
        h('output', null, result && JSON.stringify(result.z)),
}));

function mapInTab(visible: boolean) {
    return h(WindowVisibilityProvider, { visible },
        h(WavelengthAngleMap, { c: getPalette('Charcoal'), t: en }));
}

const settleMap = () => act(() => vi.advanceTimersByTimeAsync(OPTIMIZATION_PREVIEW_MS));

afterEach(() => {
    cleanup();
    wavelengthAngleMapSession.reset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('finishes the active map while hidden and requests only the latest design on return', async () => {
    vi.useFakeTimers();
    const initial = makeDefaultDesign();
    const showDesign = (thickness: number) => vi.mocked(useLiveDesign).mockReturnValue({
        design: { ...initial, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }] },
        preview: false,
    });
    wavelengthAngleMapSession.write(initial, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    let finish = () => {};
    const analysisEvaluate = vi.fn(async (operation: string, payload: { designs?: { frontLayers?: { thickness: number }[] }[] }) => {
        if (operation === 'plotPointsStop') return true;
        if (operation !== 'plotPointsRun') return { done: 1, total: 4 };
        const thickness = payload.designs?.[0]?.frontLayers?.[0]?.thickness;
        const values = Array.from({ length: 4 }, () => ({ R: (thickness ?? 0) / 1000 }));
        return thickness === 100
            ? new Promise(resolve => { finish = () => resolve({ values }); })
            : { values };
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const runs = () => analysisEvaluate.mock.calls.filter(([operation]) => operation === 'plotPointsRun');

    showDesign(100);
    const view = render(mapInTab(true));
    const toolbar = screen.getByRole('group', { name: en.wavelengthAngleMap.channel }).parentElement!;
    const labels = toolbar.textContent;
    await settleMap();
    expect(runs()).toHaveLength(1);
    expect(toolbar.textContent).toBe(labels);

    showDesign(120);
    view.rerender(mapInTab(false));
    await settleMap();
    expect(runs()).toHaveLength(1);
    expect(analysisEvaluate.mock.calls.some(([operation]) => operation === 'plotPointsStop')).toBe(false);
    await act(async () => finish());
    expect(screen.getByText('[[0.1,0.1],[0.1,0.1]]')).toBeTruthy();

    showDesign(160);
    view.rerender(mapInTab(false));
    await settleMap();
    expect(runs()).toHaveLength(1);

    view.rerender(mapInTab(true));
    await settleMap();
    expect(runs()).toHaveLength(2);
    expect(screen.getByText('[[0.16,0.16],[0.16,0.16]]')).toBeTruthy();
});

it('drops a queued map when hidden and waits for the latest input on return', async () => {
    vi.useFakeTimers();
    const design = makeDefaultDesign();
    const view = (name: string, visible = true) => {
        vi.mocked(useLiveDesign).mockReturnValue({ design: { ...design, name }, preview: false });
        return mapInTab(visible);
    };
    wavelengthAngleMapSession.write(design, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    const analysisEvaluate = vi.fn().mockResolvedValue({ values: Array.from({ length: 4 }, () => ({ R: 0.3 })) });
    vi.stubGlobal('electronAPI', { analysisEvaluate });
    const { rerender } = render(view('A'));
    await settleMap();
    rerender(view('B'));
    rerender(view('C', false));
    await settleMap();
    expect(analysisEvaluate).toHaveBeenCalledTimes(1);
    rerender(view('D'));
    const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    expect(button.disabled).toBe(true);
    await settleMap();
    expect(analysisEvaluate).toHaveBeenCalledTimes(2);
    expect(analysisEvaluate).toHaveBeenLastCalledWith('plotPointsRun', expect.objectContaining({
        designs: [expect.objectContaining({ name: 'D' })],
    }));
    expect(button.disabled).toBe(false);
});

it('holds the previous map without exporting it during the delay or the next calculation', async () => {
    vi.useFakeTimers();
    const design = makeDefaultDesign();
    const show = (name: string) => {
        vi.mocked(useLiveDesign).mockReturnValue({ design: { ...design, name }, preview: false });
        return mapInTab(true);
    };
    wavelengthAngleMapSession.write(design, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45, showTable: true,
    });
    const replies: ((value: unknown) => void)[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: (operation: string) => operation === 'plotPointsRun'
            ? new Promise(resolve => replies.push(resolve)) : Promise.resolve(true),
    });
    const answer = (index: number, R: number) => act(async () => {
        replies[index]!({ values: Array.from({ length: 4 }, () => ({ R })) });
    });
    const { rerender } = render(show('A'));
    await settleMap();
    await answer(0, .1);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    const table = screen.getByRole('table');
    expect(button.disabled).toBe(false);
    rerender(show('B'));
    expect(button.disabled).toBe(true);
    expect(table.closest('[inert]')).toBeTruthy();
    await settleMap();
    expect(button.disabled).toBe(true);
    expect(screen.getByText('[[0.1,0.1],[0.1,0.1]]').closest('[inert]')).toBeTruthy();
    rerender(show('C'));
    await settleMap();
    await answer(1, .2);
    expect(button.disabled).toBe(true);
    await answer(2, .3);
    expect(screen.getByText('[[0.3,0.3],[0.3,0.3]]').closest('[inert]')).toBeNull();
    expect(button.disabled).toBe(false);
    expect(screen.getByRole('table')).toBe(table);
});

it('waits until visible to calculate a map first mounted in a background tab', async () => {
    vi.useFakeTimers();
    const design = makeDefaultDesign();
    vi.mocked(useLiveDesign).mockReturnValue({ design, preview: false });
    wavelengthAngleMapSession.write(design, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    const analysisEvaluate = vi.fn().mockResolvedValue({ values: Array.from({ length: 4 }, () => ({ R: 0.3 })) });
    vi.stubGlobal('electronAPI', { analysisEvaluate });

    const view = render(mapInTab(false));
    await settleMap();
    expect(analysisEvaluate).not.toHaveBeenCalled();

    view.rerender(mapInTab(true));
    await settleMap();
    expect(analysisEvaluate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('[[0.3,0.3],[0.3,0.3]]')).toBeTruthy();
});

it.each([
    ['front', 'front_only', 'side', []],
    ['back', 'back_only', 'side', []],
    ['total', 'front_only', 'total', []],
    ['back', 'back_only', 'side', [{ material: 'builtin:SiO2', thickness: 100 }]],
] as const)('draws the %s map even when the selected side is bare (%s, %s, %j)', async (side, surfaceMode, mfEvalMode, frontLayers) => {
    const design = { ...makeDefaultDesign(), surfaceMode, mfEvalMode, frontLayers: [...frontLayers] };
    vi.mocked(useLiveDesign).mockReturnValue({ design, preview: false });
    wavelengthAngleMapSession.write(design, {
        channel: 'R', lambdaStart: 500, lambdaEnd: 550, lambdaStep: 50,
        angleStart: 0, angleEnd: 45, angleStep: 45,
    });
    const values = [0.04, 0.041, 0.05, 0.051];
    const analysisEvaluate = vi.fn().mockResolvedValue({ values: values.map(R => ({ R })) });
    vi.stubGlobal('electronAPI', { analysisEvaluate });

    render(h(WavelengthAngleMap, { c: getPalette('Charcoal'), t: en }));

    expect(await screen.findByText('[[0.04,0.041],[0.05,0.051]]')).toBeTruthy();
    expect(analysisEvaluate).toHaveBeenCalledWith('plotPointsRun', expect.objectContaining({
        quantity: { family: 'optical', polarization: 'avg', side },
    }));
});
