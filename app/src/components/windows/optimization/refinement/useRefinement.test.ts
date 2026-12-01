import { fireEvent, renderHook } from '@testing-library/react';
import { createElement, type ContextType, type ReactNode } from 'react';
import { expect, it } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { DesignContext } from '../../../../state/DesignContext.js';
import { WindowVisibilityProvider } from '../../windowVisibility.js';
import { useRefinement } from './useRefinement.js';

it('only handles F5 while the mounted Refinement tab is visible', () => {
    const designContext = { design: { id: 'refinement-shortcut', meritOperands: [] } } as unknown as ContextType<typeof DesignContext>;
    let visible = false;
    const { result, rerender } = renderHook(() => useRefinement({ t: en }), {
        wrapper: ({ children }: { children: ReactNode }) => createElement(DesignContext.Provider, { value: designContext },
            createElement(WindowVisibilityProvider, { visible }, children)),
    });

    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(true);
    expect(result.current.stopReason).toBeNull();
    visible = true;
    rerender();
    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(false);
    expect(result.current.stopReason).toBe('noOperands');
    visible = false;
    rerender();
    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(true);
});
