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
            result: { thicknessStatus: 'fitted', thicknessNm: 124, residuals: { T: { rms: 0.001 } } } });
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
