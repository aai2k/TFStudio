import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import * as echarts from 'echarts';
import type { ContextType, PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { DesignContext, DesignProvider, makeDefaultDesign, useDesign } from '../../../state/DesignContext.js';
import { OPTIMIZATION_PREVIEW_MS, useLiveDesign } from '../../../state/useLiveDesign.js';
import { initCatalogs, notifyCatalogsChanged } from '../../../utils/materials/catalogManager.js';
import * as deviations from '../../../utils/physics/systematicDeviations.js';
import { WindowVisibilityProvider } from '../windowVisibility.js';
import { AdmittanceDiagram } from './admittanceDiagram/AdmittanceDiagram.js';
import { AntireflectionLimit } from './antireflectionLimit/AntireflectionLimit.js';
import { ColorEvaluation } from './colorEvaluation/ColorEvaluation.js';
import { EFieldEvaluation } from './eFieldEvaluation/EFieldEvaluation.js';
import { EllipsometryEvaluation } from './ellipsometryEvaluation/EllipsometryEvaluation.js';
import { Inhomogeneities } from './inhomogeneities/Inhomogeneities.js';
import * as interlayers from './inhomogeneities/model.js';
import { inhomogeneityDesignSession } from './inhomogeneities/sessionState.js';
import { useInhomogeneities } from './inhomogeneities/useInhomogeneities.js';
import { IntegralValues } from './integralValues/IntegralValues.js';
import { LayerSensitivity } from './layerSensitivity/LayerSensitivity.js';
import { LayerThicknesses } from './layerThicknesses/LayerThicknesses.js';
import * as thickness from './layerThicknesses/thicknessModel.js';
import * as profile from './refractiveIndexProfiler/profileModel.js';
import { RefractiveIndexProfiler } from './refractiveIndexProfiler/RefractiveIndexProfiler.js';
import { RoughnessScattering } from './roughnessScattering/RoughnessScattering.js';
import * as scattering from './roughnessScattering/model.js';
import { roughnessDesignSession } from './roughnessScattering/sessionState.js';
import { useRoughnessScattering } from './roughnessScattering/useRoughnessScattering.js';
import { StressAnalysis } from './stressAnalysis/StressAnalysis.js';
import { useStressAnalysis } from './stressAnalysis/useStressAnalysis.js';
import { SystematicDeviations } from './systematicDeviations/SystematicDeviations.js';
import { systematicDeviationsSession } from './systematicDeviations/sessionState.js';
import { useSystematicDeviations } from './systematicDeviations/useSystematicDeviations.js';
import { TiltedAdmittances } from './tiltedAdmittances/TiltedAdmittances.js';
import { tiltedAdmittancesSession } from './tiltedAdmittances/sessionState.js';
import { TurningSensitivity } from './turningSensitivity/TurningSensitivity.js';

afterEach(() => {
    cleanup();
    tiltedAdmittancesSession.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const props = { c: getPalette(), t: en, theme: 'Light' };
const base = {
    ...makeDefaultDesign(),
    meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }],
};
const layers = (thickness: number) => [{ id: 'film', material: 'builtin:SiO2', thickness }];

function frame(d: number, liveUpdate = false, isOptimizing = true, id = base.id) {
    const design = { ...base, id, frontLayers: layers(d) };
    return { design, isOptimizing, liveUpdate, evalMode: 'front', hasActiveDesign: true } as unknown as ContextType<typeof DesignContext>;
}

function backend() {
    const run = vi.fn((_operation: string, _payload: unknown) => new Promise(() => {}));
    vi.stubGlobal('electronAPI', { analysisEvaluate: run });
    return run;
}

it.each([
    LayerSensitivity, AdmittanceDiagram, EllipsometryEvaluation, EFieldEvaluation, StressAnalysis,
    ColorEvaluation, IntegralValues, TurningSensitivity, AntireflectionLimit, Inhomogeneities,
    RoughnessScattering, SystematicDeviations,
].map(Window => ({ name: Window.name, Window })))('holds $name with Auto-update off and reads the final design', ({ Window }) => {
    vi.useFakeTimers();
    initCatalogs({});
    const run = backend();
    const show = (d: number, running = true) => <DesignContext.Provider value={frame(d, false, running)}>
        <Window {...props} />
    </DesignContext.Provider>;
    const { rerender } = render(show(100));
    const initial = run.mock.calls.length;
    expect(initial).toBeGreaterThan(0);
    rerender(show(110));
    rerender(show(120));
    act(() => vi.advanceTimersByTime(2 * OPTIMIZATION_PREVIEW_MS));
    expect(run).toHaveBeenCalledTimes(initial);
    rerender(show(130, false));
    expect(run).toHaveBeenCalledTimes(2 * initial);
});

it('recomputes tilted admittances for changed materials, independent of layer thickness', () => {
    initCatalogs({});
    tiltedAdmittancesSession.write(null, { material: 'lab:Film' });
    const run = backend();
    const film = (index: number) => ({ 'lab:Film': { name: 'Film', formulaNum: -1, tabData: [[400, index, 0], [800, index, 0]] } });
    const original = film(1.8);
    const show = (d: number, materials = original) => {
        const context = frame(d)!;
        return <DesignContext.Provider value={{ ...context, design: { ...context.design, materials } }}>
            <TiltedAdmittances {...props} />
        </DesignContext.Provider>;
    };
    const { rerender } = render(show(100));
    rerender(show(110));
    expect(run).toHaveBeenCalledTimes(1);
    rerender(show(110, film(1.9)));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { materials: { 'lab:Film': { tabData: [[400, 1.9, 0], [800, 1.9, 0]] } } } });
});

it('holds the layer thickness and refractive index calculations until the run ends', () => {
    const rows = vi.spyOn(thickness, 'computeThicknessRows');
    const index = vi.spyOn(profile, 'computeProfileForSide');
    const show = (d: number, running = true) => <DesignContext.Provider value={frame(d, false, running)}>
        <LayerThicknesses {...props} />
        <RefractiveIndexProfiler {...props} />
    </DesignContext.Provider>;
    const { rerender } = render(show(100));
    rerender(show(110));
    expect(rows).toHaveBeenCalledTimes(1);
    expect(index).toHaveBeenCalledTimes(1);
    rerender(show(130, false));
    expect(rows).toHaveBeenCalledTimes(2);
    expect(index).toHaveBeenCalledTimes(2);
});

it('samples only the latest thickness, switches designs immediately and skips hidden previews', () => {
    vi.useFakeTimers();
    const run = backend();
    const show = (d: number, id = 'a', visible = true) => <DesignContext.Provider value={frame(d, true, true, id)}>
        <WindowVisibilityProvider visible={visible}><TurningSensitivity {...props} /></WindowVisibilityProvider>
    </DesignContext.Provider>;
    const { rerender } = render(show(100));
    rerender(show(110));
    rerender(show(120));
    act(() => vi.advanceTimersByTime(OPTIMIZATION_PREVIEW_MS - 1));
    expect(run).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { id: 'a', frontLayers: layers(120) } });
    rerender(show(130, 'b'));
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { id: 'b', frontLayers: layers(130) } });
    rerender(show(140, 'b', false));
    act(() => vi.advanceTimersByTime(OPTIMIZATION_PREVIEW_MS));
    expect(run).toHaveBeenCalledTimes(3);
    rerender(show(150, 'b'));
    expect(run).toHaveBeenCalledTimes(4);
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { id: 'b', frontLayers: layers(150) } });
});

it('holds the right design across switches and visibility changes with Auto-update off', () => {
    const run = backend();
    const show = (d: number, id: string, visible = true) => <DesignContext.Provider value={frame(d, false, true, id)}>
        <WindowVisibilityProvider visible={visible}><TurningSensitivity {...props} /></WindowVisibilityProvider>
    </DesignContext.Provider>;
    const { rerender } = render(show(100, 'a'));
    rerender(show(120, 'b'));
    rerender(show(130, 'b', false));
    rerender(show(140, 'b'));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { id: 'b', frontLayers: layers(120) } });
});

it.each([false, true])('skips local calculations while hidden and resumes on the latest stack (optimizing %s)', optimizing => {
    vi.useFakeTimers();
    const rows = vi.spyOn(thickness, 'computeThicknessRows');
    const index = vi.spyOn(profile, 'computeProfileForSide');
    const show = (d: number, visible: boolean) => <DesignContext.Provider value={frame(d, true, optimizing)}>
        <WindowVisibilityProvider visible={visible}>
            <LayerThicknesses {...props} />
            <RefractiveIndexProfiler {...props} />
        </WindowVisibilityProvider>
    </DesignContext.Provider>;
    const { rerender } = render(show(100, true));
    rerender(show(110, false));
    rerender(show(120, false));
    act(() => vi.advanceTimersByTime(OPTIMIZATION_PREVIEW_MS));
    expect(rows).toHaveBeenCalledTimes(1);
    expect(index).toHaveBeenCalledTimes(1);
    rerender(show(130, true));
    expect(rows).toHaveBeenCalledTimes(2);
    expect(index).toHaveBeenCalledTimes(2);
    expect(rows.mock.lastCall?.[0]?.frontLayers).toMatchObject(layers(130));
    expect(index.mock.lastCall?.[0]?.frontLayers).toMatchObject(layers(130));
});

it.each([LayerThicknesses, RefractiveIndexProfiler].map(Window => ({ Window })))(
    'keeps the $Window.name chart zoom while a hidden design is renamed', ({ Window }) => {
        initCatalogs({});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(480);
        const init = vi.fn((host: HTMLElement) => echarts.init(host, null, { renderer: 'svg', width: 800, height: 480 }));
        vi.stubGlobal('echarts', { ...echarts, init });
        const original = frame(100, false, false)!;
        const layer = original.design.frontLayers[0]!;
        original.design.frontLayers = Array.from({ length: 10 }, (_, i) => ({ ...layer, id: String(i) }));
        const renamed = { ...original, design: { ...original.design, name: 'Renamed' } };
        const show = (value: typeof original, visible: boolean) => <DesignContext.Provider value={value}>
            <WindowVisibilityProvider visible={visible}><Window {...props} /></WindowVisibilityProvider>
        </DesignContext.Provider>;
        const { rerender } = render(show(original, true));
        const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
        expect(button.disabled).toBe(false);
        const chart = init.mock.results[0]!.value as echarts.EChartsType;
        const left = () => chart.convertFromPixel({ xAxisIndex: 0 }, 100);
        const initial = left();
        chart.dispatchAction({ type: 'dataZoom', start: 20, end: 70 });
        const zoomed = left();
        expect(zoomed).not.toEqual(initial);
        rerender(show(original, false));
        rerender(show(renamed, false));
        expect(button.disabled).toBe(true);
        expect(chart.isDisposed()).toBeFalsy();
        rerender(show(renamed, true));
        expect(init).toHaveBeenCalledOnce();
        expect(left()).toEqual(zoomed);
        expect(button.disabled).toBe(false);
    });

it('prepares only the latest tolerance requests when a hidden design changes', () => {
    const run = backend();
    const rough = vi.spyOn(scattering, 'roughnessRequest');
    const inh = vi.spyOn(interlayers, 'inhomogeneityRequest');
    const dev = vi.spyOn(deviations, 'deviatedSpectraRequest');
    let active = frame(100, false, false);
    let visible = true;
    const wrapper = ({ children }: PropsWithChildren) => <DesignContext.Provider value={active}>
        <WindowVisibilityProvider visible={visible}>{children}</WindowVisibilityProvider>
    </DesignContext.Provider>;
    const { rerender } = renderHook(() => ({
        rough: useRoughnessScattering(en.roughnessScattering),
        inh: useInhomogeneities(en.inhomogeneities),
        dev: useSystematicDeviations(),
    }), { wrapper });
    const counts = () => [rough, inh, dev, run].map(spy => spy.mock.calls.length);
    expect(counts()).toEqual([1, 1, 2, 4]);
    visible = false;
    rerender();
    visible = true;
    rerender();
    expect(counts()).toEqual([1, 1, 2, 4]);
    visible = false;
    for (const d of [110, 120, 130]) {
        active = frame(d, false, false);
        rerender();
    }
    expect(counts()).toEqual([1, 1, 2, 4]);
    visible = true;
    rerender();
    expect(counts()).toEqual([2, 2, 4, 8]);
    for (const [, payload] of run.mock.calls.slice(4)) {
        expect(payload).toMatchObject({ designs: expect.arrayContaining([expect.objectContaining({ frontLayers: layers(130) })]) });
    }
});

it.each([Inhomogeneities, RoughnessScattering, SystematicDeviations].map(Window => ({ Window })))(
    'retains the $Window.name table read-only across hidden edits until all replies arrive', async ({ Window }) => {
        initCatalogs({});
        const replies: ((lambda: number) => void)[] = [];
        vi.stubGlobal('electronAPI', {
            analysisEvaluate: (_: string, { designs }: { designs: unknown[] }) => new Promise(resolve => {
                replies.push(lambda => resolve(designs.map(() => ({
                    lambda: [lambda], series: [{ R: [.2], T: [.8], A: [0], Rs: [.2], Rp: [.2], Ts: [.8], Tp: [.8] }],
                }))));
            }),
        });
        const reply = (lambda: number) => act(async () => { replies.shift()!(lambda); });
        const show = (value: ReturnType<typeof frame>, visible: boolean) => <DesignContext.Provider value={value}>
            <WindowVisibilityProvider visible={visible}><Window {...props} /></WindowVisibilityProvider>
        </DesignContext.Provider>;
        const first = frame(100, false, false);
        const last = frame(130, false, false);
        const { rerender } = render(show(first, true));
        const count = Window === SystematicDeviations ? 2 : 1;
        expect(replies).toHaveLength(count);
        for (let i = 0; i < count; i++) await reply(550);
        const button = screen.getByRole<HTMLButtonElement>('button', { name: en.dataTable.export });
        const section = button.closest('section')!;
        fireEvent.click(section.querySelector('button[aria-expanded]')!);
        const rows = () => section.querySelector('tbody.tf-copyable')!;
        expect(rows().textContent).toContain('550');
        expect(button.disabled).toBe(false);
        rerender(show(first, false));
        rerender(show(last, false));
        expect(replies).toHaveLength(0);
        expect(button.disabled).toBe(true);
        rerender(show(last, true));
        expect(replies).toHaveLength(count);
        for (let i = 0; i < count; i++) {
            expect(button.disabled).toBe(true);
            expect(rows().textContent).toContain('550');
            expect(rows().closest('[inert]')).toBeTruthy();
            await reply(600);
        }
        expect(replies).toHaveLength(0);
        expect(rows().textContent).toContain('600');
        expect(rows().closest('[inert]')).toBeNull();
        expect(button.disabled).toBe(false);
    });

it('refreshes catalog data without advancing a held stack', () => {
    const view = (d: number, catalogRevision: number) => {
        const value = frame(d)!;
        value.catalogRevision = catalogRevision;
        value.design.frontLayers[0]!.material = 'custom:Film';
        return value;
    };
    let active = view(100, 1);
    // Saving a different optimizer stack may omit the held layer's material.
    active.design.materials = { 'custom:Film': { n: 1.5 } };
    const wrapper = ({ children }: PropsWithChildren) => <DesignContext.Provider value={active}>{children}</DesignContext.Provider>;
    const { result, rerender } = renderHook(() => useLiveDesign().design, { wrapper });
    const first = result.current;
    active = view(120, 1);
    rerender();
    expect(result.current).toBe(first);
    active = view(140, 2);
    active.design.frontLayers[0]!.material = 'custom:Other';
    active.design.materials = { 'custom:Other': { n: 1.4 } };
    rerender();
    expect(result.current).not.toBe(first);
    expect(result.current.frontLayers[0]!.thickness).toBe(100);
    const refreshed = result.current;
    expect(refreshed.materials?.['custom:Film']).toEqual({ n: 1.5 });
    active = view(160, 2);
    active.design.materials = { 'custom:Other': { n: 1.4 } };
    rerender();
    expect(result.current).toBe(refreshed);

    // The store only backs up materials needed by the latest stack. The
    // held stack still needs Film when it is removed from the catalog.
    active = view(175, 3);
    active.design.frontLayers[0]!.material = 'custom:Other';
    act(() => notifyCatalogsChanged({ 'custom:Film': { n: 1.7 } }));
    rerender();
    expect(result.current.materials?.['custom:Film']).toEqual({ n: 1.7 });
    expect(result.current.frontLayers[0]!.thickness).toBe(100);
});

it('applies a manual edit in the first render after a held preview', () => {
    const readings: number[] = [];
    const { result } = renderHook(() => {
        readings.push(useLiveDesign().design.frontLayers[0]?.thickness ?? 0);
        return useDesign();
    }, { wrapper: DesignProvider });
    act(() => {
        result.current.beginOptimization();
        result.current.setLiveUpdate(false);
    });
    act(() => result.current.updateDesign({ frontLayers: layers(110) }, { transient: true }));
    readings.length = 0;
    act(() => result.current.updateDesign({ frontLayers: layers(120) }));
    expect(readings[0]).toBe(120);
});

it('writes interlayers, roughness and deviations to the newly selected design', () => {
    backend();
    const first = frame(100, false, true, 'first')!;
    const second = frame(140, false, true, 'second')!;
    let active = first;
    const wrapper = ({ children }: PropsWithChildren) => <DesignContext.Provider value={active}>{children}</DesignContext.Provider>;
    const { result, rerender } = renderHook(() => ({
        interlayers: useInhomogeneities(en.inhomogeneities),
        roughness: useRoughnessScattering(en.roughnessScattering),
        deviations: useSystematicDeviations(),
    }), { wrapper });
    active = second;
    rerender();
    act(() => {
        result.current.interlayers.upsertInterlayer('front', 0, { thickness: 4 });
        result.current.roughness.setUniformSigma(2);
        result.current.roughness.setInterfaceRange('front', 0, 'short');
        result.current.deviations.updateGlobal('globalThicknessOffset', 3);
        result.current.deviations.updateMat('builtin:SiO2', 'dn', 0.01);
    });
    expect.soft(inhomogeneityDesignSession.peek(second.design).inh).toMatchObject({ interlayers: [{ thickness: 4 }] });
    expect.soft(roughnessDesignSession.peek(second.design).rough).toMatchObject({ sigma: 2, ranges: ['short'] });
    expect.soft(systematicDeviationsSession.peek(second.design).dev).toMatchObject({
        globalThicknessOffset: 3, perMaterial: { 'builtin:SiO2': { dn: 0.01 } },
    });
    expect(inhomogeneityDesignSession.peek(first.design).inh).toBeNull();
    expect(roughnessDesignSession.peek(first.design).rough).toBeNull();
    expect(systematicDeviationsSession.peek(first.design).dev).toBeNull();
});

it('uses the current stack when running a manual deviation calculation during a held preview', () => {
    const run = backend();
    const { result } = renderHook(() => ({ ctx: useDesign(), model: useSystematicDeviations() }), { wrapper: DesignProvider });
    act(() => {
        result.current.ctx.updateDesign({ frontLayers: layers(100) });
        result.current.ctx.setLiveUpdate(false);
        result.current.ctx.beginOptimization();
    });
    act(() => result.current.ctx.updateDesign({ frontLayers: layers(120) }, { transient: true }));
    expect(result.current.model.design.frontLayers).toEqual(layers(100));
    act(() => result.current.model.runSweep());
    expect(run.mock.lastCall?.[1]).toMatchObject({ designs: expect.arrayContaining([
        expect.objectContaining({ frontLayers: layers(120) }),
    ]) });
});

it('keeps stress settings editable while optimizer notifications are held', () => {
    const run = backend();
    const { result } = renderHook(() => ({ ctx: useDesign(), stress: useStressAnalysis() }), { wrapper: DesignProvider });
    act(() => {
        result.current.ctx.setLiveUpdate(false);
        result.current.ctx.beginOptimization();
    });
    run.mockClear();
    act(() => result.current.ctx.updateDesign({ frontLayers: layers(110) }, { transient: true }));
    expect(run).not.toHaveBeenCalled();
    act(() => result.current.stress.setDiameterMm(40));
    act(() => result.current.stress.setThicknessMm(3));
    expect(result.current.stress).toMatchObject({ diameterMm: 40, thicknessMm: 3 });
    expect(run.mock.lastCall?.[1]).toMatchObject({ design: { substrate: { diameterMm: 40, thickness: 3 } } });
});
