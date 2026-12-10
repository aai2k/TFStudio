import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../../../constants/colorPalettes.js';
import en from '../../../../constants/locales/en.js';
import { DesignProvider } from '../../../../state/DesignContext.js';
import { BUILTIN_COATINGS } from '../../../../utils/coatingLibrary/builtin/index.js';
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

it('keeps filters and folder expansion when switching sources and clears the selected coating', () => {
    render(h(DesignProvider, null, h(CoatingLibrary, { c: getPalette(), t: en })));
    const sources = within(screen.getByRole('group', { name: ts.sourceHeading }));
    const list = within(screen.getByRole('listbox'));
    const apply = screen.getByRole('button', { name: ts.apply });
    const type = screen.getByRole('combobox', { name: ts.saveDialog.type });

    fireEvent.change(type, { target: { value: 'bandpass' } });
    fireEvent.click(list.getByRole('button', { name: /Band-pass/ }));
    fireEvent.click(list.getByRole('option', { name: /H-alpha filter/ }));
    expect(apply).toHaveProperty('disabled', false);

    fireEvent.click(sources.getByRole('button', { name: ts.sourceUser }));
    expect(sources.getByRole('button', { name: ts.sourceUser, pressed: true })).toBeTruthy();
    expect(screen.getByText(ts.emptyUser)).toBeTruthy();
    expect(screen.getByRole('button', { name: ts.delete })).toHaveProperty('disabled', true);

    fireEvent.click(sources.getByRole('button', { name: ts.sourceBuiltin }));
    expect(type).toHaveProperty('value', 'bandpass');
    expect(list.getByRole('button', { name: /Band-pass/, expanded: true })).toBeTruthy();
    expect(list.getByRole('option', { name: /H-alpha filter/, selected: false })).toBeTruthy();
    expect(apply).toHaveProperty('disabled', true);
});

it('lets the user switch both named sides in Save current coating', () => {
    render(h(DesignProvider, null, h(CoatingLibrary, { c: getPalette(), t: en })));
    fireEvent.click(screen.getByRole('button', { name: ts.saveCurrent }));
    const side = within(screen.getByRole('group', { name: ts.saveDialog.side }));
    for (const name of [ts.saveDialog.back, ts.saveDialog.front]) {
        fireEvent.click(side.getByRole('button', { name }));
        expect(side.getByRole('button', { name, pressed: true })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: ts.saveDialog.cancel }));
    expect(screen.queryByRole('heading', { name: ts.saveDialog.title })).toBeNull();
});

it('labels the filter fields and updates the count while editing numeric text', () => {
    render(h(DesignProvider, null, h(CoatingLibrary, { c: getPalette(), t: en })));
    const search = screen.getByRole('searchbox', { name: ts.searchPlaceholder });
    const substrate = screen.getByRole('combobox', { name: ts.substrate });
    const lambda = screen.getByRole('textbox', { name: ts.lambdaLabel });
    const maxLayers = screen.getByRole('textbox', { name: ts.maxLayersLabel });
    const total = BUILTIN_COATINGS.length;

    fireEvent.change(search, { target: { value: 'H-alpha filter' } });
    expect(screen.getByText(ts.count(1, total))).toBeTruthy();
    fireEvent.change(substrate, { target: { value: 'builtin:BK7' } });
    expect(screen.getByText(ts.count(0, total))).toBeTruthy();
    fireEvent.change(substrate, { target: { value: 'builtin:SiO2' } });
    fireEvent.change(lambda, { target: { value: '656,3' } });
    expect(lambda).toHaveProperty('value', '656,3');
    expect(screen.getByText(ts.count(1, total))).toBeTruthy();

    fireEvent.change(lambda, { target: { value: '550' } });
    expect(screen.getByText(ts.count(0, total))).toBeTruthy();
    fireEvent.change(lambda, { target: { value: '' } });
    expect(screen.getByText(ts.count(1, total))).toBeTruthy();

    fireEvent.change(maxLayers, { target: { value: '2' } });
    expect(maxLayers).toHaveProperty('value', '2');
    expect(screen.getByText(ts.count(0, total))).toBeTruthy();
    fireEvent.change(maxLayers, { target: { value: '21' } });
    expect(screen.getByText(ts.count(1, total))).toBeTruthy();
});

it('keeps Share available when there is no active design to save or apply to', () => {
    const state = { designs: {}, activeDesignId: null };
    render(h(DesignProvider, { ...state, onDesignChange: () => {}, getDesignState: () => state },
        h(CoatingLibrary, { c: getPalette(), t: en })));

    expect(screen.getByRole('button', { name: ts.saveCurrent })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: ts.apply })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: ts.share.button }));
    expect(screen.getByRole('heading', { name: ts.share.title })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ts.share.close }));
    expect(screen.queryByRole('heading', { name: ts.share.title })).toBeNull();
});
