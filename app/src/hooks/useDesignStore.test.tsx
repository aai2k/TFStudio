import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { stepWriteOptions } from '../components/ui/numberField.js';
import { useThicknessStep } from '../components/windows/design/designEditor/useThicknessStep.js';
import { useVariator } from '../components/windows/optimization/variator/useVariator.js';
import { DesignProvider, useDesign } from '../state/DesignContext.js';
import { useLiveDesign } from '../state/useLiveDesign.js';
import { useDesignStore } from './useDesignStore.js';

vi.mock('../components/windows/analysis/useAnalysisEvaluation.js', () => ({ useAnalysisEvaluation: () => ({}) }));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

function openDesign<T>(useTool: () => T) {
    vi.useFakeTimers();
    let store!: ReturnType<typeof useDesignStore>;
    function Workspace({ children }: { children: ReactNode }) {
        store = useDesignStore();
        return <DesignProvider designs={store.designs} activeDesignId={store.activeDesignId}
            getDesignState={store.getDesignState} onDesignChange={store.handleDesignChange} editRevisions={store.editRevisions}
            historyView={store.historyView} onCheckpoint={store.pushCheckpoint} onJumpToHistory={store.jumpToHistory}>
            {children}
        </DesignProvider>;
    }
    const { result } = renderHook(() => ({ ...useDesign(), tool: useTool() }), { wrapper: Workspace });
    act(() => store.activateDesign({ id: 'A' }));
    return { result, store, isDirty: () => !!store.dirtyDesigns.A };
}

it('marks each successful history move before the next render and only for the affected design', () => {
    const { result, store } = openDesign(useLiveDesign);
    const { updateDesign, getDesignRevision, jumpToHistory } = result.current;
    act(() => {
        updateDesign({ notes: 'first' });
        updateDesign({ notes: 'second' });
        expect(getDesignRevision()).toBe(2);
        store.undo();
        expect(getDesignRevision()).toBe(3);
        store.redo();
        expect(getDesignRevision()).toBe(4);
        jumpToHistory(0);
        expect(getDesignRevision('A')).toBe(5);
        expect(getDesignRevision('B')).toBe(0);
    });
    expect(result.current.design.notes).toBe('');
});

it('does not count idle moves, checkpoints or transient optimizer frames as edits', () => {
    const { store, result } = openDesign(useLiveDesign);
    const { updateDesign, getDesignRevision, checkpoint, jumpToHistory } = result.current;
    act(() => {
        store.undo();
        store.redo();
        jumpToHistory(0);
        checkpoint();
        updateDesign({ notes: 'preview' }, { transient: true });
        jumpToHistory(1);
        store.redo();
    });
    expect(getDesignRevision()).toBe(0);
    expect(result.current.design.notes).toBe('preview');
});

it('shows history moves during an optimization even with Auto-update off', () => {
    const { store, result } = openDesign(useLiveDesign);
    const { updateDesign, beginOptimization, setLiveUpdate, jumpToHistory } = result.current;
    act(() => updateDesign({ notes: 'first' }));
    act(() => updateDesign({ notes: 'second' }));
    act(() => {
        setLiveUpdate(false);
        beginOptimization();
    });
    act(() => updateDesign({ notes: 'preview' }, { transient: true }));
    expect(result.current.tool.design.notes).toBe('second');
    act(() => store.undo());
    expect(result.current.tool.design.notes).toBe('first');
    act(() => store.redo());
    expect(result.current.tool.design.notes).toBe('preview');
    act(() => jumpToHistory(1));
    expect(result.current.tool.design.notes).toBe('first');
});

it('counts Variator thickness edits while keeping a single undo checkpoint', () => {
    const { result, store } = openDesign(useVariator);
    const { getDesignRevision, design } = result.current;
    act(() => result.current.tool.setSub(0.2));
    act(() => result.current.tool.setSub(0.3));
    expect(getDesignRevision()).toBe(2);
    expect(result.current.history.currentIndex).toBe(1);
    act(() => store.undo());
    expect(result.current.design.substrate).toEqual(design.substrate);
});

it('counts repeated number field steps and clears dirty when returning to the saved value', () => {
    const { result, store, isDirty } = openDesign(useLiveDesign);
    const { design, updateDesign, getDesignRevision } = result.current;
    store.diskDesignsRef.current.A = design;
    act(() => { updateDesign({ referenceWavelength: 600 }, stepWriteOptions({ continues: false })); });
    expect(isDirty()).toBe(true);
    act(() => { updateDesign({ referenceWavelength: design.referenceWavelength }, stepWriteOptions({ continues: true })); });
    expect(getDesignRevision()).toBe(2);
    expect(isDirty()).toBe(false);
    expect(result.current.history.currentIndex).toBe(1);
});

it('counts every thickness tick in one undoable burst', () => {
    const { result } = openDesign(function useStep() {
        const { design, updateDesign } = useDesign();
        return useThicknessStep({
            design, updateDesign, side: 'front', selectedIds: new Set(), refLambda: 550,
            layers: design.frontLayers as Parameters<typeof useThicknessStep>[0]['layers'],
        });
    });
    const { updateDesign, getDesignRevision } = result.current;
    act(() => { updateDesign({ frontLayers: [{ id: 'L', material: 'MgF2', thickness: 100 }] }); });
    act(() => result.current.tool('L', 'nm', 1, {}));
    act(() => result.current.tool('L', 'nm', 1, {}));
    expect(result.current.design.frontLayers[0]!.thickness).toBe(102);
    expect(getDesignRevision()).toBe(3);
    expect(result.current.history.currentIndex).toBe(2);
});
