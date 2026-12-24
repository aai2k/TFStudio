import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { DesignProvider } from '../../../state/DesignContext.js';
import { makeDefaultDesign } from '../../../utils/io/newDesign.js';
import { HistoryWindow } from './HistoryWindow.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('delays the cone progress label in the history cell and shows the result immediately', async () => {
    const design = {
        ...makeDefaultDesign(), cone: { enabled: true, halfAngleDeg: 5 },
        meritOperands: [{ id: 'target', type: 'MNT', enabled: true, weight: 1, target: 5 }],
    };
    const state = { designs: { [design.id]: design }, activeDesignId: design.id };
    vi.stubGlobal('electronAPI', { analysisEvaluate: async () => [{ mf: 3, materialMissing: false }] });
    render(<DesignProvider {...state} getDesignState={() => state} onDesignChange={vi.fn()}
        historyView={{ entries: [design], currentIndex: 0 }}>
        <HistoryWindow c={getPalette()} t={en} />
    </DesignProvider>);
    const cell = screen.getByText(en.analysisEvaluation.computing);
    expect(cell.classList.contains('tf-delayed-show')).toBe(true);
    expect(await screen.findByText('3.000000')).toBe(cell);
    expect(cell.classList.contains('tf-delayed-show')).toBe(false);
});
