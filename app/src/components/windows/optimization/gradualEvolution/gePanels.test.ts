import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { getSynthesisSmartSeed, setSynthesisSmartSeed } from '../../../../utils/synthesis/synthesisConfig.js';
import { synthesisSidebarSession } from '../synthesisShared/sessionState.js';
import { LeftSidebar } from './gePanels.js';

afterEach(() => {
    cleanup();
    synthesisSidebarSession.reset();
    localStorage.clear();
});

function sidebar(running: boolean) {
    return createElement(LeftSidebar, {
        running, c: getPalette('Light'), t: en, catalogs: [], selectedCats: new Set<string>(),
        maxLayers: 50, maxGeCycles: 16, targetMF: 0.001, dlsIter: 30, dMin: 15,
        maxMNT: 0, deepSearch: 0, operands: [],
        onToggleCat: vi.fn(), onMaxLayers: vi.fn(), onMaxGeCycles: vi.fn(), onTargetMF: vi.fn(),
        onDlsIter: vi.fn(), onDMin: vi.fn(), onDeepSearch: vi.fn(),
    });
}

const smartSeed = () => screen.getByLabelText<HTMLInputElement>(en.gradualEvolution.smartSeed);

it('shows smart starting design off under the default Preserve bulk mode during a run', () => {
    render(sidebar(true));
    expect(smartSeed().checked).toBe(false);
    expect(smartSeed().disabled).toBe(true);
});

it.each([true, false])('keeps the saved smart starting design choice (%s) while Preserve bulk is active', saved => {
    setSynthesisSmartSeed(saved, 'ge');
    const view = render(sidebar(false));
    expect(smartSeed().checked).toBe(false);
    expect(smartSeed().disabled).toBe(true);
    expect(getSynthesisSmartSeed('ge')).toBe(saved);

    fireEvent.click(screen.getByText(en.gradualEvolution.advanced, { exact: false }));
    const mode = screen.getByDisplayValue(en.settings.synthSeedPreserveBulk);
    fireEvent.change(mode, { target: { value: 'refine' } });
    expect(smartSeed().disabled).toBe(false);
    expect(smartSeed().checked).toBe(saved);
    fireEvent.click(smartSeed());
    expect(getSynthesisSmartSeed('ge')).toBe(!saved);

    fireEvent.change(mode, { target: { value: 'preserve-bulk' } });
    expect(smartSeed().checked).toBe(false);
    expect(smartSeed().disabled).toBe(true);
    expect(getSynthesisSmartSeed('ge')).toBe(!saved);

    fireEvent.change(mode, { target: { value: 'refine' } });
    expect(smartSeed().checked).toBe(!saved);
    view.rerender(sidebar(true));
    expect(smartSeed().disabled).toBe(true);
    expect(smartSeed().checked).toBe(!saved);
    view.rerender(sidebar(false));
    expect(smartSeed().disabled).toBe(false);
    expect(smartSeed().checked).toBe(!saved);
});
