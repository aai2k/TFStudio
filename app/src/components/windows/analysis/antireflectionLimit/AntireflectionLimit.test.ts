import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { AntireflectionLimit } from './AntireflectionLimit.js';
import { limitSession } from './LimitControls.js';
import { limitOption, type LimitResult } from './LimitChart.js';

vi.mock('./LimitChart.js', async importOriginal => ({
    ...await importOriginal<typeof import('./LimitChart.js')>(),
    LimitChart: ({ result }: { result: LimitResult }) =>
        h('output', null, JSON.stringify({ floor: result.rInfinityPercent, marker: result.currentDesign })),
}));

const input = { from: 400, to: 700, n0: 1, ns: 1.52, nL: 1.45, nH: 2.35, b: 3, clusters: 10 };
const transparent = (n: number) => ({ formulaNum: 102, coefficients: [n], kTable: [] });
const coating = {
    ...makeDefaultDesign('AR', 'ar'), mfEvalMode: 'total', surfaceMode: 'both_independent',
    substrate: { material: 'glass', thickness: 1 }, materials: {
        glass: transparent(1.52), L: transparent(1.45), H: transparent(2.35),
    },
    frontLayers: [{ material: 'H', thickness: 100 }, { material: 'L', thickness: 100 }],
    backLayers: [{ material: 'Au', thickness: 50 }],
};
const windowContent = h(AntireflectionLimit, { c: getPalette('Charcoal'), t: en });
const result = { rInfinityPercent: 0.035, willeyExtrapolated: false, currentDesign: null, rows: [{
    cluster: 1, opticalThicknessNm: 403, amotchkinaPercent: 0.09, willeyPercent: 0.13, willeyExtrapolated: false,
}] };

afterEach(() => {
    cleanup();
    limitSession.reset();
    vi.unstubAllGlobals();
});

it('opens without a design and clears the old table when the band becomes invalid', async () => {
    const evaluate = vi.fn().mockResolvedValue({ ...result, rows: [{ ...result.rows[0], willeyExtrapolated: true }] });
    const save = vi.fn().mockResolvedValue({ success: false });
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate, spectrumSaveFile: save });
    render(h(DesignProvider, { activeDesignId: null, designs: {}, onDesignChange: () => {},
        getDesignState: () => ({ designs: {}, activeDesignId: null }) }, windowContent));
    expect(await screen.findByText('{"floor":0.035,"marker":null}')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledWith('antireflectionLimit', input);
    fireEvent.click(screen.getByRole('button', { name: /Results/ }));
    expect(screen.getByText('403')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.dataTable.export }));
    fireEvent.click(screen.getByRole('button', { name: en.dataTable.saveCsv }));
    expect(save).toHaveBeenCalledWith(
        expect.stringContaining(en.antireflectionLimit.extrapolatedColumn + '\n1,403,0.09,0.13,true'),
        'antireflection-limit.csv',
    );
    const high = screen.getByTitle(en.settings.analysis.fields.lambdaEnd);
    fireEvent.change(high, { target: { value: '520' } });
    fireEvent.blur(high);
    expect(screen.getByText(en.antireflectionLimit.bandRatio)).toBeTruthy();
    expect(screen.queryByText('403')).toBeNull();
    expect(evaluate).toHaveBeenCalledTimes(1);
});

it('plots the two estimates at their tabulated thickness and extends guides through the design marker', () => {
    const option = limitOption({ c: getPalette('Charcoal'), t: en, target: 0.1, result: { ...result,
        currentDesign: { opticalThicknessNm: 910, reflectancePercent: 0.08 } } },
        { amotchkina: '#00f', willey: '#f80' });
    expect(option.series).toEqual([
        [[403, 0.09]], [[403, 0.13]], [[0, 0.035], [910, 0.035]],
        [[0, 0.1], [910, 0.1]], [[910, 0.08]],
    ].map(data => expect.objectContaining({ data })));
});

it('keeps the plot and table mounted until a valid wavelength edit has been evaluated', async () => {
    let finish!: (value: LimitResult) => void;
    const evaluate = vi.fn().mockResolvedValueOnce(result)
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(h(DesignProvider, { activeDesignId: null, designs: {}, onDesignChange: () => {},
        getDesignState: () => ({ designs: {}, activeDesignId: null }) }, windowContent));
    const plot = await screen.findByRole('status');
    fireEvent.click(screen.getByRole('button', { name: /Results/ }));
    const row = screen.getByText('403');
    const high = screen.getByTitle(en.settings.analysis.fields.lambdaEnd);
    fireEvent.change(high, { target: { value: '800' } });
    expect(evaluate).toHaveBeenCalledTimes(1);
    fireEvent.blur(high);
    expect(evaluate).toHaveBeenLastCalledWith('antireflectionLimit', { ...input, to: 800 });
    expect(screen.getByRole('status')).toBe(plot);
    expect(screen.getByText('403')).toBe(row);
    const csv = screen.getByRole('button', { name: en.dataTable.export }) as HTMLButtonElement;
    expect(csv.disabled).toBe(true);
    await act(async () => finish({ ...result, rInfinityPercent: 0.04, rows: [{ ...result.rows[0]!, opticalThicknessNm: 460 }] }));
    expect(screen.getByRole('status')).toBe(plot);
    expect(plot.textContent).toContain('"floor":0.04');
    expect(screen.getByText('460')).toBeTruthy();
    expect(csv.disabled).toBe(false);
});

it('sends the open coating and displays the returned front-face comparison', async () => {
    const evaluate = vi.fn().mockResolvedValue({ ...result,
        currentDesign: { opticalThicknessNm: 380, reflectancePercent: 0.2 } });
    vi.stubGlobal('electronAPI', { analysisEvaluate: evaluate });
    render(h(DesignProvider, { activeDesignId: coating.id, designs: { [coating.id]: coating },
        onDesignChange: () => {}, getDesignState: () => ({ designs: {}, activeDesignId: null }) }, windowContent));
    expect(await screen.findByText('{"floor":0.035,"marker":{"opticalThicknessNm":380,"reflectancePercent":0.2}}')).toBeTruthy();
    expect(evaluate).toHaveBeenCalledWith('antireflectionLimit', expect.objectContaining({ design: expect.objectContaining({
        frontLayers: coating.frontLayers, backLayers: coating.backLayers,
        materials: expect.objectContaining({ H: expect.objectContaining({ coefficients: [2.35] }) }),
    }) }));
});
