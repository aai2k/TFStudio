import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { onTestFinished, vi } from 'vitest';
import { useDesignStore } from '../hooks/useDesignStore.js';
import { DesignProvider } from '../state/DesignContext.js';

export function renderDesignHook<T>(useHook: () => T) {
    vi.useFakeTimers();
    onTestFinished(() => {
        cleanup();
        vi.useRealTimers();
    });
    let store!: ReturnType<typeof useDesignStore>;
    function Workspace({ children }: { children: ReactNode }) {
        store = useDesignStore();
        return <DesignProvider designs={store.designs} activeDesignId={store.activeDesignId}
            getDesignState={store.getDesignState} onDesignChange={store.handleDesignChange} editRevisions={store.editRevisions}
            historyView={store.historyView} onCheckpoint={store.pushCheckpoint} onJumpToHistory={store.jumpToHistory}>
            {children}
        </DesignProvider>;
    }
    const { result } = renderHook(useHook, { wrapper: Workspace });
    act(() => store.activateDesign({ id: 'A' }));
    return { result, store, isDirty: () => !!store.dirtyDesigns.A };
}
