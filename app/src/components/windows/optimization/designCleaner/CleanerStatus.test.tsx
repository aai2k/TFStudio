import { act, cleanup, render, screen } from '@testing-library/react';
import { type ContextType } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignCleaner } from './DesignCleaner.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('keeps both merit labels in place and never compares different cleanup previews', async () => {
    const answers: ((mf: number) => void)[] = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => answers.push(mf => resolve({
            mf, omf: mf, computed: [mf], errors: [null], bandLevels: [null], chromas: [null], shares: [null],
        }))),
    });
    const design = { ...makeDefaultDesign(), cone: { enabled: true, halfAngleDeg: 5, gridPoints: 3 },
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, target: 5, weight: 1 }] };
    const preview = (thickness: number) => {
        const frontLayers = [{ id: 'film', material: 'builtin:SiO2', thickness }];
        const value = { design: { ...design, frontLayers } } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}><DesignCleaner c={getPalette()} t={en} /></DesignContext.Provider>;
    };
    const view = render(preview(20));
    const before = screen.getByText(en.designCleaner.mfBefore + ':');
    const after = screen.getByText(en.designCleaner.mfAfter + ':');
    await act(async () => { answers[0]!(1); answers[1]!(2); });
    expect(screen.getByText('2.000000')).toBeTruthy();
    view.rerender(preview(40));
    await act(async () => answers[2]!(3));
    expect(before.isConnected && after.isConnected).toBe(true);
    expect(screen.queryByText('2.000000')).toBeNull();
    await act(async () => answers[3]!(4));
    expect(screen.getByText('3.000000')).toBeTruthy();
    expect(screen.getByText('4.000000')).toBeTruthy();
});
