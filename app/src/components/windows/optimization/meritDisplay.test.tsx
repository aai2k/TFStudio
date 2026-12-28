import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../constants/locales/en.js';
import { DesignProvider, makeDefaultDesign, useDesign } from '../../../state/DesignContext.js';
import { initCatalogs } from '../../../utils/materials/catalogManager.js';
import { WindowVisibilityProvider } from '../windowVisibility.js';
import { useMeritOperands } from './meritFunctionEditor/useMeritOperands.js';
import { useRefinement } from './refinement/useRefinement.js';
import { sampledOn, useMeritValues } from './useMeritValues.js';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    initCatalogs();
});

function backend() {
    const calls: { flag: number | null; resolve: (mf: number) => void; reject: (error: Error) => void }[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: (operation: string, payload: { operands: { flag: number | null }[] }) => {
            expect(operation).toBe('meritDisplay');
            return new Promise((resolve, reject) => calls.push({
                flag: payload.operands[0]!.flag, reject,
                resolve: mf => resolve({ mf, omf: mf, computed: [mf], errors: [null], bandLevels: [null] }),
            }));
        },
    });
    return calls;
}

function stack(flag: number | null = null) {
    return {
        ...makeDefaultDesign(), frontLayers: [{ id: 'a', material: 'builtin:SiO2', thickness: 100 }],
        meritOperands: [{ id: 't', type: 'TAV', enabled: true, weight: 1, lambdaStart: 400, lambdaEnd: 700, flag }],
    };
}

function editor() {
    return useMeritOperands({ ...useDesign(), te: en.meritFunctionEditor });
}

function table(design: ReturnType<typeof stack>, visible = true) {
    const state = { activeDesignId: design.id, designs: { [design.id]: design } };
    return ({ children }: { children: ReactNode }) => (
        <DesignProvider {...state} getDesignState={() => state} onDesignChange={vi.fn()}>
            <WindowVisibilityProvider visible={visible}>{children}</WindowVisibilityProvider>
        </DesignProvider>
    );
}

it('shares default and fine steps separately between the editor and Refinement', async () => {
    const calls = backend();
    const wrapper = table(stack(2));
    const first = renderHook(editor, { wrapper });
    const second = renderHook(() => useRefinement({ t: en }), { wrapper });
    expect(calls.map(c => c.flag)).toEqual([null, 2]);
    await act(async () => calls[0]!.resolve(0.5));
    for (const view of [first, second]) expect(view.result.current).toMatchObject({ mf: 0.5, mfProvisional: true });
    first.unmount();
    await act(async () => calls[1]!.resolve(0.25));
    expect(second.result.current).toMatchObject({ mf: 0.25, mfProvisional: false });
    renderHook(editor, { wrapper });
    expect(calls.map(c => c.flag)).toEqual([null, 2, null, 2]);
});

it('keeps hidden tables idle and allows a retry after a shared failure', async () => {
    const calls = backend();
    const design = stack();
    const wrapper = table(design);
    renderHook(editor, { wrapper: table(design, false) });
    expect(calls).toHaveLength(0);
    renderHook(editor, { wrapper });
    renderHook(() => useRefinement({ t: en }), { wrapper });
    expect(calls).toHaveLength(1);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => calls[0]!.reject(new Error('Evaluation failed')));
    const retry = renderHook(editor, { wrapper });
    expect(calls).toHaveLength(2);
    await act(async () => calls[1]!.resolve(0.125));
    expect(retry.result.current.mf).toBe(0.125);
});

it('delivers a late answer only to the window still showing those layers', async () => {
    const calls = backend();
    const design = stack();
    const original = renderHook(editor, { wrapper: table(design) });
    const edited = renderHook(current => useMeritValues(current, current.meritOperands, false), { initialProps: design });
    expect(calls).toHaveLength(1);
    edited.rerender({ ...design, frontLayers: [{ ...design.frontLayers[0]!, thickness: 120 }] });
    expect(calls).toHaveLength(2);
    await act(async () => calls[1]!.resolve(0.3));
    await act(async () => calls[0]!.resolve(0.5));
    expect(original.result.current.mf).toBe(0.5);
    expect(edited.result.current.mf).toBe(0.3);
});

it('keeps changed materials, sampling grids and backend instances separate', () => {
    const calls = backend();
    const design = stack();
    design.frontLayers[0]!.material = 'user_lab:Film';
    const catalog = (index: number) => {
        const Film = { id: 'Film', name: 'Film', formulaNum: 102, coefficients: [index] };
        initCatalogs({ user_lab: { id: 'user_lab', name: 'Lab', source: 'user', materials: { Film } } });
    };
    const wrapper = table(design);
    catalog(1.7);
    renderHook(editor, { wrapper });
    renderHook(editor, { wrapper });
    expect(calls).toHaveLength(1);
    catalog(2.1);
    renderHook(editor, { wrapper });
    const reading = sampledOn(stack());
    renderHook(() => useMeritValues(design, design.meritOperands, false, reading));
    expect(calls).toHaveLength(3);
    const replacement = backend();
    renderHook(editor, { wrapper });
    expect(replacement).toHaveLength(1);
});
