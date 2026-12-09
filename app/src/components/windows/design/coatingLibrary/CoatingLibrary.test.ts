import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { CoatingLibrary } from './CoatingLibrary.js';
import { coatingLibrarySession } from './sessionState.js';

vi.mock('./EntryDetail.js', () => ({ EntryDetail: () => null }));

const ts = en.coatingLibrary;

afterEach(() => {
    cleanup();
    coatingLibrarySession.reset();
});

it('keeps each numeric filter and its visible label in the same wrapping item', () => {
    render(h(DesignProvider, null, h(CoatingLibrary, { c: getPalette(), t: en })));
    for (const name of [ts.lambdaLabel, ts.maxLayersLabel]) {
        const field = screen.getByRole<HTMLInputElement>('textbox', { name });
        const label = field.closest('label');
        expect(label?.textContent).toBe(name);
        expect(label?.style.display).toBe('inline-flex');
    }
});
