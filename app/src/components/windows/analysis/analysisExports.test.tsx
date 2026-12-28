import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ContextType } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../constants/locales/en.js';
import { getPalette } from '../../../constants/colorPalettes.js';
import { DesignContext, makeDefaultDesign } from '../../../state/DesignContext.js';
import { initCatalogs } from '../../../utils/materials/catalogManager.js';
import { WindowCopyProvider } from '../windowSession.js';
import { AdmittanceDiagram } from './admittanceDiagram/AdmittanceDiagram.js';
import { environmentChoiceSession } from './chrome/environmentChoice.js';
import { Inhomogeneities } from './inhomogeneities/Inhomogeneities.js';
import { MaterialDispersionEvaluation } from './materialDispersion/MaterialDispersionEvaluation.js';
import { StressAnalysis } from './stressAnalysis/StressAnalysis.js';

vi.mock('./admittanceDiagram/AdmittanceChart.js', () => ({
    AdmittanceChart: ({ series }: { series: { env?: { label: string } }[] }) =>
        <output>{series.map(line => line.env?.label).join(', ')}</output>,
}));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const locus = [{ pol: 's', side: 'front', etaS: [1.5, 0], eta0: [1, 0], arcs: [] }];
const spectrum = { lambda: [550], series: [{ R: [.2], T: [.8], A: [0] }] };
const stress = {
    rows: [{ materialName: 'SiO2', materialId: 'builtin:SiO2', layerNumber: 1, thicknessNm: 100 }],
    whole: {}, substrate: {}, missing: [],
};
const dispersion = {
    lambda: [550], values: [{ valid: true, phaseRad: 1, gdFs: 2, gddFs2: 3, todFs3: 4, groupIndex: 1.5 }],
    invalid: [], knotSamples: [], phaseContinuousOrder: 3,
};

function deferredBackend() {
    const replies: ((value: unknown) => void)[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => replies.push(resolve)),
    });
    return (value: unknown) => act(async () => { replies.shift()!(value); });
}

function expectNoResults() {
    const button = screen.queryByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    if (button) expect(button.disabled).toBe(true);
    expect(document.querySelector('section[aria-busy=true]')).toBeNull();
}

it.each([
    { Window: AdmittanceDiagram, result: [locus, locus] },
    { Window: Inhomogeneities, result: [spectrum, spectrum] },
    { Window: MaterialDispersionEvaluation, result: dispersion },
    { Window: StressAnalysis, result: stress },
])('keeps the previous $Window.name table read-only until its own answer arrives', async ({ Window, result }) => {
    initCatalogs({});
    const reply = deferredBackend();
    const base = makeDefaultDesign();
    const show = (name: string, isOptimizing = false) => {
        const design = { ...base, name, materials: {}, frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
            environments: [{ id: 'base' }, { id: 'wet', name }] };
        const value = { design, isOptimizing, liveUpdate: false, evalMode: 'front' } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId={Window.name}><Window c={getPalette()} t={en} theme="Light"/></WindowCopyProvider>
        </DesignContext.Provider>;
    };
    if (Window === AdmittanceDiagram) environmentChoiceSession.write(base, { choice: 'all' }, Window.name);
    const { rerender } = render(show('A', true));
    await reply(result);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
    const section = button.closest('section')!;
    fireEvent.click(section.querySelector('button[aria-expanded]')!);
    const body = section.querySelector('tbody')!;
    const values = body.textContent;
    expect(button.disabled).toBe(true);
    rerender(show('B'));
    expect(button.disabled).toBe(true);
    expect(body.closest('[inert]')).toBeTruthy();
    expect(body.textContent).toBe(values);
    if (Window === AdmittanceDiagram) expect(screen.getByText('1, 2 · A')).toBeTruthy();
    await reply(result);
    expect(button.disabled).toBe(false);
    expect(body.closest('[inert]')).toBeNull();
    if (Window === AdmittanceDiagram) expect(screen.getByText('1, 2 · B')).toBeTruthy();
    rerender(show('C'));
    await reply(null);
    expectNoResults();
    rerender(show('D'));
    await reply(result);
    rerender(show('E'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await reply(Promise.reject(new Error('Invalid layer')));
    expectNoResults();
});

it('drops pending admittance rows when the last layer is removed and ignores a late reply', async () => {
    const reply = deferredBackend();
    const base = makeDefaultDesign();
    const show = (thickness: number) => {
        const frontLayers = thickness ? [{ id: 'film', material: 'builtin:SiO2', thickness }] : [];
        const value = { design: { ...base, frontLayers } } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <AdmittanceDiagram c={getPalette()} t={en} theme="Light"/>
        </DesignContext.Provider>;
    };
    const { rerender } = render(show(100));
    await reply([locus]);
    rerender(show(120));
    rerender(show(0));
    expect(screen.getByText(en.admittance.noLayers)).toBeTruthy();
    expectNoResults();
    await reply([locus]);
    expectNoResults();
    rerender(show(140));
    await reply([locus]);
    expect(screen.getByRole('button', { name: en.dataTable.export })).toHaveProperty('disabled', false);
});
