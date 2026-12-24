import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ContextType } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignContext, makeDefaultDesign } from '../../../../state/DesignContext.js';
import { useWindowProgressTitle } from '../../windowProgress.js';
import { WindowCopyProvider } from '../../windowSession.js';
import { MeritFunctionEditor } from './MeritFunctionEditor.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function setupEditor(enabled: boolean, isOptimizing: boolean) {
    const answers: Array<(value: unknown) => void> = [];
    vi.stubGlobal('electronAPI', {
        analysisEvaluate: () => new Promise(resolve => answers.push(resolve)),
    });
    const answer = (mf: number) => ({ mf, omf: mf, computed: [mf], errors: [null], bandLevels: [null], chromas: [null], shares: [1] });
    const copyId = 'progress-' + enabled;
    const design = { ...makeDefaultDesign(), cone: { enabled, halfAngleDeg: 5, gridPoints: 3 },
        frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 100 }],
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }] };
    const editor = (current: typeof design) => {
        const value = { design: current, isOptimizing, liveUpdate: true } as unknown as ContextType<typeof DesignContext>;
        return <DesignContext.Provider value={value}>
            <WindowCopyProvider copyId={copyId}><MeritFunctionEditor c={getPalette()} t={en} /></WindowCopyProvider>
        </DesignContext.Provider>;
    };
    let current = design;
    const { rerender, container } = render(editor(current));
    const header = screen.getByRole('button', { name: en.meritFunctionEditor.wizard.title }).parentElement!;
    const respond = (mf: number) => act(async () => answers.shift()!(answer(mf)));
    const change = (patch: Partial<typeof design>) => {
        current = { ...current, ...patch };
        rerender(editor(current));
    };
    return { copyId, header, container, respond, change };
}

it.each([false, true])('reserves the score fields when an operand is added (cone enabled: %s)', async enabled => {
    const { header, respond, change } = setupEditor(enabled, false);
    await respond(0.125);
    const scores = Array.from(header.querySelectorAll('span')).filter(el => el.textContent === '0.125000');
    expect(scores).toHaveLength(2);
    const target = { id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 };
    change({ meritOperands: [target, { ...target, id: 'added' }] });
    for (const score of scores) {
        expect(header.contains(score)).toBe(true);
        expect(score.textContent).toBe('0.125000');
        expect(score.style.minWidth).toBeTruthy();
        expect(score.style.textAlign).toBe('left');
    }
    await respond(12.25);
    expect(scores.map(score => score.textContent)).toEqual(['12.250000', '12.250000']);
    change({ meritOperands: [] });
    expect(scores.map(score => score.textContent)).toEqual(['–', '–']);
});

it('clears the old total for a slow operand edit without copying values to new rows', async () => {
    vi.useFakeTimers();
    const { header, container, respond, change } = setupEditor(false, false);
    await respond(0.125);
    change({ meritOperands: [{ id: 'new', type: 'MNT', enabled: true, weight: 1, target: 7 }] });
    expect(container.querySelector('tbody')!.textContent).not.toContain('0.13');
    expect(header.textContent).toContain('0.125000');
    act(() => vi.advanceTimersByTime(150));
    expect(header.textContent).not.toContain('0.125000');
    await respond(0.5);
    expect(header.textContent).toContain('0.500000');
});

it.each([false, true])('clears the previous surface readings when the evaluation mode changes (cone enabled: %s)', async enabled => {
    const { header, container, respond, change } = setupEditor(enabled, false);
    await respond(0.125);
    expect(header.textContent).toContain(en.modeBar.evalBadge.front);
    expect(header.textContent).toContain('0.125000');
    const table = container.querySelector('tbody')!;
    expect(table.textContent).toContain('0.13');

    change({ mfEvalMode: 'total' });
    expect(header.textContent).toContain(en.modeBar.evalBadge.total);
    expect(header.textContent).not.toContain('0.125000');
    expect(table.textContent).not.toContain('0.13');
    await respond(0.225);
    expect(header.textContent).toContain('0.225000');

    change({ surfaceMode: 'back_only', mfEvalMode: 'side' });
    expect(header.textContent).toContain(en.modeBar.evalBadge.back);
    expect(header.textContent).not.toContain('0.225000');
    await respond(0.325);
    expect(header.textContent).toContain('0.325000');

    change({ surfaceMode: 'front_only' });
    expect(header.textContent).not.toContain('0.325000');
    await respond(0.125);
    expect(header.textContent).toContain('0.125000');
});

it('drops the cone reading when switching to a collimated beam', async () => {
    const { header, respond, change } = setupEditor(true, false);
    await respond(1);
    expect(header.textContent).toContain('1.000000');
    change({ cone: { enabled: false, halfAngleDeg: 5, gridPoints: 3 } });
    expect(header.textContent).not.toContain('1.000000');
    await respond(2);
    expect(header.textContent).toContain('2.000000');
});

it.each([false, true])('keeps merit values in place and shows slow updates only in the title (cone enabled: %s)', async enabled => {
    vi.useFakeTimers();
    const { copyId, header, respond, change } = setupEditor(enabled, true);
    const { result } = renderHook(() => useWindowProgressTitle(copyId, 'Merit', en.windowChrome));
    act(() => vi.advanceTimersByTime(75));
    expect(result.current.short).toBe('');
    await respond(0);
    const initial = header.textContent;
    expect(initial).toContain('0.000000');

    change({ frontLayers: [{ id: 'film', material: 'builtin:SiO2', thickness: 120 }] });
    act(() => vi.advanceTimersByTime(250));
    expect(header.textContent).toBe(initial);
    act(() => vi.advanceTimersByTime(150));
    expect(result.current.short).toBe('…');
    expect(header.textContent).toBe(initial);
    await respond(3);
    expect(header.textContent).toContain('3.000000');
    expect(result.current.short).toBe('');

    // The badge changes immediately, before the next sampled layer update.
    change({ mfEvalMode: 'total' });
    expect(header.textContent).toContain(en.modeBar.evalBadge.total);
    expect(header.textContent).not.toContain('3.000000');
    act(() => vi.advanceTimersByTime(250));
    expect(header.textContent).not.toContain('3.000000');
    await respond(4);
    expect(header.textContent).toContain('4.000000');
});
