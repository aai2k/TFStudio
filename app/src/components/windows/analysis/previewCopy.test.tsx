import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ContextType } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { DesignContext, makeDefaultDesign } from '../../../state/DesignContext.js';
import { colorReport } from '../../../utils/physics/colorimetry.js';
import { ColorEvaluation } from './colorEvaluation/ColorEvaluation.js';
import { colorEvaluationSession } from './colorEvaluation/sessionState.js';
import { LayerSensitivity } from './layerSensitivity/LayerSensitivity.js';
import { layerSensitivitySession } from './layerSensitivity/sessionState.js';

vi.mock('./colorEvaluation/chartFigure.js', () => ({ CHART_MIN_HEIGHT: 220, ChromaticityChart: () => null }));

afterEach(() => {
    cleanup();
    colorEvaluationSession.reset();
    layerSensitivitySession.reset();
    vi.unstubAllGlobals();
});

function preview(Window: typeof LayerSensitivity, flag = 0) {
    const replies: ((value: unknown) => void)[] = [];
    const writeText = vi.fn();
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => replies.push(resolve)),
        clipboard: { writeText },
    });
    const base = makeDefaultDesign();
    const show = (thickness: number, isOptimizing: boolean) => {
        const design = { ...base, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness }],
            meritOperands: [{ id: 'r', type: 'RGT', lambdaStart: 450, lambdaEnd: 600, weight: 1, flag }] };
        const value = { design, isOptimizing, liveUpdate: true, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}><Window c={getPalette()} t={en} /></DesignContext.Provider>;
    };
    const { rerender } = render(show(100, true));
    return {
        finish: () => rerender(show(120, false)),
        answer: (value: unknown) => act(async () => { replies.shift()!(value); }),
        button: () => screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export }),
        body: () => screen.getByRole('table').querySelector('tbody')!,
        writeText,
    };
}

it.each([0, 3])('allows copying only the final layer ranking for step flag %i', async flag => {
    layerSensitivitySession.write(null, { showChart: false });
    const { answer, finish, body, button, writeText } = preview(LayerSensitivity, flag);
    const ranking = (thickness: number, sensitivity: number) => ({ rows: [{
        side: 'front', layerIndex: 0, materialId: 'builtin:SiO2', thickness, deltaNm: 1, deltaMFAbs: 2, sensitivity,
    }] });
    await answer(ranking(100, 5));
    expect(body().hasAttribute('inert')).toBe(true);
    expect(button().disabled).toBe(true);
    finish();
    if (flag) {
        await answer(ranking(120, 10));
        expect(body().textContent).toContain('10.0');
        expect(body().hasAttribute('inert')).toBe(true);
        expect(button().disabled).toBe(true);
    }
    await answer(ranking(120, 15));
    expect(body().hasAttribute('inert')).toBe(false);
    fireEvent.click(button());
    await act(async () => { fireEvent.click(screen.getByText(en.dataTable.copyCsv)); });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(',120,1,2,15,'));
});

it.each([false, true])('keeps color values visible but unselectable until final, results open %s', async showTable => {
    colorEvaluationSession.write(null, { showTable, angleMode: 'list', thetas: [0] });
    const { answer, finish, body, button } = preview(ColorEvaluation);
    const colors = (value: number) => {
        const report = colorReport({ lambda: [400, 500, 600, 700], values: [value, value, value, value] });
        return [[{ theta: 0, report: { ...report, rgbFit: report.rgb } }]];
    };
    await answer(colors(.25));
    expect(body().textContent).toContain('25.000');
    expect(body().hasAttribute('inert')).toBe(true);
    finish();
    expect(body().textContent).toContain('25.000');
    expect(body().hasAttribute('inert')).toBe(true);
    expect(button().disabled).toBe(true);
    await answer(colors(.75));
    expect(body().textContent).toContain('75.000');
    expect(body().hasAttribute('inert')).toBe(false);
    expect(button().disabled).toBe(false);
});
