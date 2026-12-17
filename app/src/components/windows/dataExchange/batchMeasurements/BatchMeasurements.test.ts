// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { DesignContext } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { makeMeasuredCurve } from '../../../../utils/io/spectrumTable.js';
import { useWindowProgress } from '../../windowProgress.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { SurfaceEquation } from './SurfaceView.js';
import { legendLabels, surfaceRange } from './surfaceScale.js';
import { PositionPlots } from './PositionPlots.js';
import { BatchMeasurements } from './BatchMeasurements.js';
import { worksheet, type Design } from './model.js';
import type { CharacterizationEvent } from '../../../../backend/types/CharacterizationEvent.js';

const backend = vi.hoisted(() => ({
    handler: null as ((event: CharacterizationEvent) => void) | null,
    start: vi.fn(async () => 12),
    stop: vi.fn(async () => true),
}));
vi.mock('../../../../backend/index.ts', async importOriginal => ({
    ...await importOriginal<object>(),
    onCharacterization: async (handler: typeof backend.handler) => {
        backend.handler = handler;
        return () => { backend.handler = null; };
    },
    startCharacterization: backend.start,
    stopCharacterization: backend.stop,
}));
vi.mock('../../analysis/opticalEvaluation/SpectrumChart.js', () => ({ SpectrumChart: () => null }));
vi.mock('../../analysis/ellipsometryEvaluation/EllipsometryChart.js', () => ({ EllipsometryChart: () => null }));

function BatchTitleProgress() {
    return h('span', { 'data-testid': 'batch-title-progress' }, String(useWindowProgress('batch-fit') ?? 'idle'));
}

it('keeps substrate plot coordinates in CSS pixels as its pane resizes', () => {
    let reportSize: (width: number, height: number) => void;
    vi.stubGlobal('ResizeObserver', class {
        constructor(private callback: (entries: { contentRect: DOMRect }[]) => void) {}
        observe(element: Element) {
            if (element.matches('.bm-plate-area'))
                reportSize = (w, h) => this.callback([{ contentRect: new DOMRect(0, 0, w, h) }]);
        }
        disconnect() {}
    });
    try {
        const { container } = render(h(PositionPlots, { c: getPalette(), t: en,
            geometry: { shape: 'rectangle', width: 100, height: 100 }, rows: [], selected: undefined,
            armed: false, arm: vi.fn(), clear: vi.fn(), choose: vi.fn(), place: () => true, resize: () => true }));
        const svg = container.querySelector('svg.bm-plate')!;
        for (const [width, height] of [[420, 230], [190, 230], [420, 135]] as const) {
            act(() => reportSize(width, height));
            const box = svg.getAttribute('viewBox')!.split(' ').map(Number);
            expect(box.slice(2)).toEqual([width, height]);
            expect([...svg.querySelectorAll('text')].map(e => e.textContent)).toContain('x (mm)');
        }
    } finally { vi.unstubAllGlobals(); }
});

it('writes curve and coordinate edits to the design and keeps a completed fit on cancellation', async () => {
    const x = Array.from({ length: 10 }, (_, i) => 400 + i * 15);
    let design: Design = { ...makeDefaultDesign('Batch witness'), measuredCurves: [
        makeMeasuredCurve({ id: 'transmission', name: 'Witness transmission', quantity: 'T', x, y: x.map(() => 0.8) }),
    ] };
    let backgrounded = false;
    const renderBatch = () => h(WindowCopyProvider, { copyId: 'batch-fit' },
        h('div', { hidden: backgrounded }, h(BatchMeasurements, { c: getPalette('Charcoal'), t: en })));
    const renderWindow = () => h(DesignContext.Provider, { value: {
        design, checkpoint: vi.fn(), updateDesign: (patch: Partial<Design>) => {
            design = { ...design, ...patch };
            rendered.rerender(renderWindow());
        },
    } as unknown as React.ContextType<typeof DesignContext> }, h(BatchTitleProgress), renderBatch());
    const rendered = render(renderWindow());
    fireEvent.click(screen.getByRole('button', { name: 'Add position' }));
    fireEvent.click(screen.getByRole('button', { name: 'P01 · T' }));
    const picker = screen.getByPlaceholderText(en.nkCharacterization.searchCurves);
    fireEvent.change(picker, { target: { value: 'Witness transmission' } });
    fireEvent.click(screen.getByText('Witness transmission (0°)'));
    for (const [axis, value] of [['x', '10'], ['y', '5']] as const) {
        const cell = screen.getByRole('textbox', { name: 'P01 · ' + axis });
        fireEvent.focus(cell); fireEvent.change(cell, { target: { value } }); fireEvent.blur(cell);
    }
    expect(worksheet(design).positions[0]).toMatchObject({ refs: { T: 'transmission' }, xy: [10, 5] });
    const coordinates = screen.getByRole('combobox', { name: en.batchMeasurements.coordinates }) as HTMLSelectElement;
    expect(coordinates.value).toBe('cartesian');
    fireEvent.change(coordinates, { target: { value: 'polar' } });
    expect(coordinates.value).toBe('polar');
    expect(screen.getByRole('columnheader', { name: 'θ (°)' })).toBeTruthy();
    expect(Number((screen.getByRole('textbox', { name: 'P01 · r' }) as HTMLInputElement).value)).toBeCloseTo(Math.hypot(10, 5));
    fireEvent.change(coordinates, { target: { value: 'cartesian' } });
    expect((screen.getByRole('textbox', { name: 'P01 · x' }) as HTMLInputElement).value).toBe('10');
    expect(worksheet(design).positions[0]!.xy).toEqual([10, 5]);
    fireEvent.click(screen.getByRole('button', { name: 'Add position' }));
    fireEvent.click(screen.getByRole('button', { name: 'P02 · T' }));
    fireEvent.change(screen.getByPlaceholderText(en.nkCharacterization.searchCurves), { target: { value: 'Witness transmission' } });
    fireEvent.click(screen.getByText('Witness transmission (0°)'));
    fireEvent.click(screen.getByRole('button', { name: 'Fit all' }));
    await waitFor(() => expect(backend.start).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('batch-title-progress').textContent).toBe('0');
    backgrounded = true;
    rendered.rerender(renderWindow());
    await act(async () => {
        backend.handler?.({ kind: 'finished', run: 12, end: 'done', error: null,
            result: { thicknessStatus: 'fitted', thicknessNm: 124, residuals: { T: { rms: 0.001 } },
                fit: { rangeNm: [400, 535], n: { kind: 'cauchy', coefficients: [1.5, 0.01] }, k: { kind: 'zero', coefficients: [] } } } });
    });
    await waitFor(() => expect(backend.start).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('batch-title-progress').textContent).toBe('50');
    backgrounded = false;
    rendered.rerender(renderWindow());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(backend.stop).toHaveBeenCalledWith(12));
    await waitFor(() => expect(within(screen.getByRole('status')).getByText('Cancelled')).toBeTruthy());
    expect(screen.getByTestId('batch-title-progress').textContent).toBe('idle');
    expect(screen.getByText('124')).toBeTruthy();
    expect(screen.getByText('0.1000')).toBeTruthy();
    fireEvent.click(screen.getByText('P01', { selector: 'button' }));
    expect(screen.getByRole('button', { name: 'n and k' })).toBeTruthy();
    const wavelength = screen.getByTitle('Wavelength');
    fireEvent.change(wavelength, { target: { value: '500' } });
    fireEvent.blur(wavelength);
    expect(screen.getByText('n (500 nm)')).toBeTruthy();
    expect(screen.getByText('1.540000')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '0' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Surface map' }));
    const quantity = screen.getByTitle('Quantity') as HTMLSelectElement;
    expect(quantity.value).toBe('photometry');
    fireEvent.change(quantity, { target: { value: 'k-photometry' } });
    expect(screen.getByText('k · T / R · 500 nm')).toBeTruthy();
    const mapNm = screen.getByTitle('Wavelength');
    fireEvent.change(mapNm, { target: { value: '800' } });
    fireEvent.blur(mapNm);
    expect(screen.getByText(en.batchMeasurements.outsideFitRange)).toBeTruthy();
    expect(screen.queryByText('1.540000')).toBeNull();
    expect(screen.getByText('124')).toBeTruthy();
    expect(backend.start).toHaveBeenCalledTimes(2);
    design = { ...design, measuredCurves: [{ ...design.measuredCurves![0]!, aoi: 30 }] };
    rendered.rerender(renderWindow());
    expect(screen.queryByRole('option', { name: 'k · T / R' })).toBeNull();
    expect(screen.queryByText('124')).toBeNull();
});

it('distinguishes small index differences and uses compact labels for weak extinction', () => {
    const index = legendLabels([2.132418, 2.132422]).map(label => label.text);
    expect(new Set(index).size).toBe(4);
    expect(Number(index[0])).toBeCloseTo(2.132418, 7);
    expect(legendLabels([1.943e-6, 2.089e-6]).every(label => label.text.includes('e-6'))).toBe(true);
    const p = { x: 0, y: 0, z: 1.53 };
    expect(surfaceRange([p], [[p, p, { ...p, z: p.z + Number.EPSILON }]])).toEqual([p.z, p.z]);
    expect(legendLabels([0, 0])).toEqual([{ fraction: 0.5, text: '0' }]);
});

it('keeps each signed surface term and its variable together when the equation wraps', () => {
    const { container } = render(h(SurfaceEquation, {
        coefficients: [253.886, 0.0150521, 0.0180455, -0.00160722, 0.000750202, -0.00402118],
        model: 'quadratic', symbol: 'd',
    }));
    expect([...container.querySelectorAll('span')].map(term => term.textContent?.trim())).toEqual([
        'd = 253.89', '+ 0.01505 x', '+ 0.01805 y', '− 0.001607 x²', '+ 0.0007502 xy', '− 0.004021 y²',
    ]);
});
