import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { DesignProvider } from '../../../state/DesignContext.js';
import { Variator } from '../optimization/variator/Variator.js';
import { ColorEvaluation } from './colorEvaluation/ColorEvaluation.js';
import { GDGDDEvaluation } from './gdGddEvaluation/GDGDDEvaluation.js';
import { OpticalEvaluation } from './opticalEvaluation/OpticalEvaluation.js';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it.each([
    { Window: OpticalEvaluation, label: en.opticalEval.targets },
    { Window: GDGDDEvaluation, label: en.gdgdd.targets },
    { Window: ColorEvaluation, label: en.colorEval.targets },
    { Window: Variator, label: en.variator.targets },
])('shows a bullseye on the Targets button in $Window.name', ({ Window, label }) => {
    vi.stubGlobal('electronAPI', { analysisEvaluate: () => new Promise(() => {}) });
    render(<Window c={getPalette()} t={en} theme="Light" />, { wrapper: DesignProvider });
    const button = screen.getByRole('button', { name: label });
    expect(button.querySelectorAll('svg[aria-hidden="true"] circle')).toHaveLength(3);
});
