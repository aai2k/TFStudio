import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import { makeCoatingEntry } from '../../utils/coatingLibrary/entryModel.js';
import type { CoatingEntry } from '../../utils/coatingLibrary/types.js';
import { CoatingChooserLibrary } from './CoatingChooserLibrary.js';
import type { CoatingSource } from './coatingSources.js';

const c = getPalette();
const ts = en.coatingLibrary;
const { nextPage, previousPage } = en.opticalEval.measurement;

afterEach(cleanup);

function item(kind: CoatingSource['kind'], id: string, name: string, libraryEntry?: CoatingEntry): CoatingSource {
    return { kind, id: `${kind}/${id}`, name, libraryEntry, get design(): never { throw new Error('The list resolved a design'); } };
}

function group(label: string, count: number) {
    return screen.getByRole('button', { name: `${label} ${count}` });
}

it('uses library class order, labels, colors and metadata from the stored entry', () => {
    const entry = makeCoatingEntry({ name: 'Mirror sample', type: 'bandpass', substrate: 'BK7', bands: [[500, 600], [700, 800]],
        aoi: 30, polarization: 's', use: 'To isolate a signal', layers: [{ material: 'SiO2', thickness: 91 }, { material: 'TiO2', thickness: 80 }] });
    const coating = item('builtin', entry.id, entry.name, entry);
    const ar = makeCoatingEntry({ name: 'Second coating', type: 'ar' });
    const catalog = { sources: [coating, item('user', ar.id, ar.name, ar)], libraryLoading: false };
    const onSelect = vi.fn();
    const props = { catalog, c, t: en, filter: 'all' as const, query: '', onSelect };
    const { rerender } = render(<CoatingChooserLibrary {...props}/>);
    const bandpass = group(ts.types.bandpass, 1);
    expect(screen.getAllByRole('button')).toEqual([group(ts.types.ar, 1), bandpass]);
    expect(bandpass.getAttribute('aria-expanded')).toBe('false');
    expect(bandpass.style.borderLeftColor).toBe('rgb(74, 144, 226)');

    fireEvent.click(bandpass);
    expect(bandpass.getAttribute('aria-expanded')).toBe('true');
    const row = screen.getByRole('button', { name: entry.name, pressed: false });
    expect(row.getAttribute('title')).toBe(entry.use);
    expect(row.textContent).toContain(`2 layers · BK7 · 500-600, 700-800 ${en.units.nm} · 30° s · ${ts.sourceBuiltin}`);
    const firstLayer = screen.getByTitle(`1: SiO2 91.0 ${en.units.nm}`);
    const secondLayer = screen.getByTitle(`2: TiO2 80.0 ${en.units.nm}`);
    expect(firstLayer.style.background).not.toBe(secondLayer.style.background);

    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(coating.id);
    rerender(<CoatingChooserLibrary {...props} selectedId={coating.id}/>);
    expect(screen.getByRole('button', { name: entry.name, pressed: true })).toBe(row);
    fireEvent.click(group(ts.types.ar, 1));
    expect(bandpass.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: entry.name })).toBeNull();
});

it('bounds rows for 50,000 entries and resets expansion and paging when the query or shelf changes', () => {
    const n = 50_000;
    const sources = Array.from({ length: n }, (_, i) => item('user', String(i), `Coating ${i}`));
    sources.push(item('builtin', 'b', 'Built-in coating'), item('file', 'f', 'Imported design'));
    const catalog = { sources, libraryLoading: false };
    const onSelect = vi.fn();
    const props = { catalog, c, t: en, filter: 'user' as const, query: '', onSelect };
    const { rerender } = render(<CoatingChooserLibrary {...props}/>);
    fireEvent.click(group(ts.types.other, n));
    expect(screen.getAllByRole('button', { name: /^Coating \d+$/ })).toHaveLength(32);
    expect((screen.getByRole('button', { name: previousPage }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: nextPage }));
    expect(screen.getByRole('button', { name: 'Coating 32' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Coating 0' })).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();

    rerender(<CoatingChooserLibrary {...props} query="49999"/>);
    fireEvent.click(screen.getByRole('button', { name: 'Coating 49999' }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('user/49999');
    expect(screen.queryByRole('navigation')).toBeNull();

    rerender(<CoatingChooserLibrary {...props} filter="builtin"/>);
    const other = group(ts.types.other, 1);
    expect(other.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(other);
    expect(screen.getByRole('button', { name: 'Built-in coating' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Imported design' })).toBeNull();
});

it('searches stored metadata and keeps legacy classes in Other', () => {
    const entry = { ...makeCoatingEntry({ name: 'Sample', tags: ['telecom'] }), type: 'legacy-type' };
    const catalog = { sources: [item('user', entry.id, entry.name, entry)], libraryLoading: false };
    render(<CoatingChooserLibrary catalog={catalog} c={c} t={en} filter="all" query=" TELECOM " onSelect={vi.fn()}/>);
    expect(group(ts.types.other, 1).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Sample' })).toBeTruthy();
});

it('reveals the existing selection on its page as entries arrive', () => {
    const props = { c, t: en, filter: 'user' as const, query: '', selectedId: 'user/64', onSelect: vi.fn() };
    const { rerender } = render(<CoatingChooserLibrary {...props} catalog={{ sources: [], libraryLoading: true }}/>);
    expect(screen.getByRole('status').textContent).toBe(en.windowChrome.working);

    const sources = Array.from({ length: 65 }, (_, i) => item('user', String(i), `Coating ${i}`));
    rerender(<CoatingChooserLibrary {...props} catalog={{ sources, libraryLoading: false }}/>);
    expect(screen.getByRole('button', { name: 'Coating 64', pressed: true })).toBeTruthy();
    expect((screen.getByRole('button', { name: nextPage }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();

    rerender(<CoatingChooserLibrary {...props} query="unmatched" catalog={{ sources, libraryLoading: false }}/>);
    expect(screen.getByRole('status').textContent).toBe(ts.emptyFiltered);
});
