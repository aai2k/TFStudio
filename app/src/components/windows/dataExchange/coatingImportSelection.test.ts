import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../constants/colorPalettes.js';
import en from '../../../constants/locales/en.js';
import { parseCodevSeq } from '../../../utils/io/codevCoatingFile.js';
import { makeDefaultDesign } from '../../../utils/io/newDesign.js';
import { parseZemaxCoating } from '../../../utils/io/zemaxCoatingFile.js';
import { ImportTab } from './codevCoatings/ImportTab.js';
import { CoatingsTab } from './zemaxCoatings/CoatingsTab.js';

afterEach(cleanup);

const props = {
    c: getPalette(), t: en, design: makeDefaultDesign(), hasActiveDesign: true,
    loading: false, panelWidth: null, setPanelWidth: vi.fn(), onLoad: vi.fn(),
    importCoating: vi.fn(), saveToLibrary: vi.fn(),
};

it('allows copying CODE V layer and summary values without selecting controls or labels', () => {
    const stack = parseCodevSeq('MUL; MDA; PHT Y; WL 550; COA 87.5 0 2.1; SUB 1.52; MEX');
    render(h(ImportTab, { ...props, z: en.codevCoatings, stack, fileName: 'test.seq' }));
    for (const value of ['87.50', 'n 2.1', 'n 1.52']) {
        expect(screen.getByText(value).closest('.tf-copyable')).toBeTruthy();
    }
    expect(screen.getByText(en.codevCoatings.summarySubstrate).closest('.tf-copyable')).toBeNull();
    expect(screen.getByText(en.codevCoatings.colThickness).closest('.tf-copyable')).toBeNull();
    expect(screen.getByText(en.codevCoatings.saveToLibrary).closest('.tf-copyable')).toBeNull();
});

it('allows copying Zemax layer values while keeping the coating list unselectable', () => {
    const doc = parseZemaxCoating('COAT Example\nMgF2 0.125 1');
    render(h(CoatingsTab, {
        ...props, z: en.zemaxCoatings, doc, fileName: 'test.dat', refNm: 550, selCoating: 0, setSelCoating: vi.fn(),
    }));
    expect(screen.getByText('125.00 nm').closest('.tf-copyable')).toBeTruthy();
    expect(screen.getByText('MgF2').closest('.tf-copyable')).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Example' }).closest('.tf-copyable')).toBeNull();
    expect(screen.getByText(en.zemaxCoatings.colThickness).closest('.tf-copyable')).toBeNull();
    expect(screen.getByText(en.zemaxCoatings.saveToLibrary).closest('.tf-copyable')).toBeNull();
});
