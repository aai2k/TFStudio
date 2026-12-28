import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDesignStore } from '../../../../hooks/useDesignStore.js';
import { DesignProvider, useDesign } from '../../../../state/DesignContext.js';
import { acceptDesign, showCandidate } from './showAcceptedDesign.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

function openPreview(renameBetween = false) {
    vi.useFakeTimers();
    let store!: ReturnType<typeof useDesignStore>;
    function Workspace({ children }: { children: ReactNode }) {
        store = useDesignStore();
        return <DesignProvider designs={store.designs} activeDesignId={store.activeDesignId}
            getDesignState={store.getDesignState} onDesignChange={store.handleDesignChange}
            editRevisions={store.editRevisions} onCheckpoint={store.pushCheckpoint}>
            {children}
        </DesignProvider>;
    }
    const { result } = renderHook(useDesign, { wrapper: Workspace });
    act(() => store.activateDesign({ id: 'A' }));
    const { design, updateDesign, checkpoint } = result.current;
    const controller = new AbortController();
    const ctx = {
        designRef: { current: design }, baseDesignRef: { current: design },
        updateDesignRef: { current: updateDesign }, abortRef: { current: controller },
    };
    act(() => {
        checkpoint();
        acceptDesign(ctx, { frontLayers: [{ id: 'film', material: 'MgF2', thickness: 83 }] });
        showCandidate(ctx, { frontLayers: [{ id: 'trial', material: 'TiO2', thickness: 23 }] });
        if (renameBetween) store.setDesigns(all => ({ ...all, A: { ...all.A!, name: 'Renamed' } }));
        showCandidate(ctx, { frontLayers: [{ id: 'trial', material: 'TiO2', thickness: 25 }] });
    });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(25);
    return { result, store, controller, updateDesign, checkpoint, ctx };
}

it('keeps accepted layers in Undo and Redo when several edits beat cancellation', () => {
    const { result, store, updateDesign, controller } = openPreview();
    act(() => {
        updateDesign({ notes: 'first' });
        updateDesign({ notes: 'second' });
        controller.abort();
    });
    const shown = () => [result.current.design.frontLayers[0]?.thickness, result.current.design.notes];
    expect(shown()).toEqual([83, 'second']);
    act(() => store.undo());
    expect(shown()).toEqual([83, 'first']);
    act(() => store.undo());
    expect(shown()).toEqual([83, '']);
    act(() => store.redo());
    expect(shown()).toEqual([83, 'first']);
});

it('uses the accepted layers for a checkpoint and a history move during preview', () => {
    const { result, store, checkpoint, controller } = openPreview();
    act(() => {
        checkpoint();
        store.undo();
        controller.abort();
    });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(83);
    act(() => store.redo());
    expect(result.current.design.frontLayers[0]?.thickness).toBe(83);
});

it('preserves an external rename even without a render before abort', () => {
    const { result, store, controller } = openPreview();
    act(() => {
        store.setDesigns(all => ({ ...all, A: { ...all.A!, name: 'Renamed' } }));
        controller.abort();
    });
    expect(result.current.design).toMatchObject({ name: 'Renamed', frontLayers: [{ thickness: 83 }] });
});

it('keeps the accepted stack and the new name across a rename between candidates', () => {
    const { result, store, updateDesign, controller } = openPreview(true);
    act(() => {
        updateDesign({ notes: 'Keep my note' });
        controller.abort();
    });
    const accepted = { name: 'Renamed', frontLayers: [{ thickness: 83 }] };
    expect(result.current.design).toMatchObject({ ...accepted, notes: 'Keep my note' });
    act(() => store.undo());
    expect(result.current.design).toMatchObject({ ...accepted, notes: '' });
});

it('derives a newly symmetric back from the accepted front', () => {
    const { result, updateDesign, controller } = openPreview();
    act(() => {
        updateDesign({ surfaceMode: 'symmetric' });
        controller.abort();
    });
    expect(result.current.design).toMatchObject({
        surfaceMode: 'symmetric', frontLayers: [{ thickness: 83 }], backLayers: [{ thickness: 83 }],
    });
});

it('leaves a rejected layer move out of undo and keeps the preview until Stop', () => {
    const { result, controller } = openPreview();
    act(() => result.current.moveLayer('front', 'trial', 'up'));
    expect(result.current.getDesignRevision()).toBe(0);
    expect(result.current.design.frontLayers[0]?.thickness).toBe(25);
    act(() => controller.abort());
    expect(result.current.design.frontLayers[0]?.thickness).toBe(83);
});

it('keeps an explicit layer edit and undoes it to the accepted stack', () => {
    const { result, store, controller } = openPreview();
    act(() => {
        result.current.updateLayer('front', 'trial', { thickness: 47 });
        controller.abort();
    });
    expect(result.current.design.frontLayers[0]?.thickness).toBe(47);
    act(() => store.undo());
    expect(result.current.design.frontLayers[0]?.thickness).toBe(83);
});

it('matches a back-only preview even when its front is from an earlier candidate', () => {
    const { result, store, controller, updateDesign, ctx } = openPreview();
    act(() => {
        showCandidate(ctx, { backLayers: [{ id: 'back', material: 'SiO2', thickness: 45 }] });
        updateDesign({ notes: 'Edited' });
        controller.abort();
    });
    const accepted = { frontLayers: [{ thickness: 83 }], backLayers: [] };
    expect(result.current.design).toMatchObject({ ...accepted, notes: 'Edited' });
    act(() => store.undo());
    expect(result.current.design).toMatchObject({ ...accepted, notes: '' });
});
