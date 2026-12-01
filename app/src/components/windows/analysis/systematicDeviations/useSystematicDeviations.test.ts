import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDesign } from '../../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { releaseWindowCopy, WindowCopyProvider } from '../../windowSession.js';
import { useSystematicDeviations } from './useSystematicDeviations.js';

vi.mock('../../../../state/DesignContext.js', () => ({ useDesign: vi.fn() }));

const copyId = 'systematic-deviation-copy';
const wrapper = ({ children }: { children: ReactNode }) => createElement(WindowCopyProvider, { copyId }, children);
const openWindow = () => renderHook(useSystematicDeviations, { wrapper });

afterEach(() => {
    cleanup();
    releaseWindowCopy(copyId);
    vi.unstubAllGlobals();
});

it('keeps the active deviation sweep through a docking remount', async () => {
    const design = {
        ...makeDefaultDesign(),
        frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
    };
    vi.mocked(useDesign).mockReturnValue({ design } as ReturnType<typeof useDesign>);
    let finish = () => {};
    const answer = { lambda: [550], series: [{ R: [.1], T: [.9], A: [0] }] };
    const analysisEvaluate = vi.fn(async (_operation: string, { designs }: { designs: unknown[] }) => {
        if (designs.length === 1) return [answer];
        return new Promise(resolve => { finish = () => resolve(designs.map(() => answer)); });
    });
    vi.stubGlobal('electronAPI', { analysisEvaluate });

    const before = openWindow();
    await act(async () => before.result.current.runSweep());
    before.unmount();
    const after = openWindow();
    expect(after.result.current.sweepRunning).toBe(true);
    await act(async () => after.result.current.runSweep());
    expect(analysisEvaluate.mock.calls.filter(([, request]) => request.designs.length > 1)).toHaveLength(1);

    await act(async () => finish());
    expect(after.result.current.sweepRunning).toBe(false);
    expect(after.result.current.sweepResult?.R2D).toHaveLength(21);
});
