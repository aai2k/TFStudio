import { fireEvent, render, screen, within, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import en from '../../constants/locales/en.js';
import { getPalette } from '../../constants/colorPalettes.js';
import type { CoatingSource } from './coatingSources.js';
import { CoatingPicker } from './coatingPicker.js';

const w = en.coatingAppearance;
const source = (id: string, name: string, kind: CoatingSource['kind'], side?: 'front' | 'back'): CoatingSource =>
    ({ id, name, kind, side, get design(): never { throw new Error('Browsing evaluated a stack'); } });
beforeAll(() => {
    if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);

function mount(sources: CoatingSource[] = []) {
    const assign = vi.fn();
    const row = { id: 'project/abc', name: 'Mirror', folderPath: 'Optics/A' };
    const catalog = { sources, getSource: (id: string) => sources.find(s => s.id === id), loadLibrary: vi.fn(),
        importTfs: vi.fn(async () => [source('file/f/front','Lens','file','front'), source('file/f/back','Lens','file','back')]),
        projectDesigns: vi.fn(() => ({ rows: [row], total: 1 })), libraryLoading: false, error: null };
    render(<CoatingPicker t={en} c={getPalette()} catalog={catalog} assign={assign} label={w.rearFace} value="bare"/>);
    const trigger = screen.getByLabelText(w.rearFace) as HTMLSelectElement;
    const open = (id: string) => fireEvent.change(trigger, {target: {value: id}});
    return { assign, catalog, trigger, open };
}

it('keeps the face menu short and pages library names without resolving coatings', () => {
    const n = 50_000;
    const { assign, catalog, trigger, open } = mount(Array.from({ length: n }, (_, i) => source('user/' + i, 'Mirror ' + i, 'user')));
    expect(trigger.options).toHaveLength(5);
    expect(catalog.loadLibrary).not.toHaveBeenCalled();
    open('library');
    expect(catalog.loadLibrary).toHaveBeenCalledOnce();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByRole('button', {name: /Mirror/})).toHaveLength(32);
    fireEvent.click(dialog.getByRole('button', {name: en.opticalEval.measurement.nextPage}));
    expect(dialog.getByRole('button', {name: 'Mirror 32 My coatings'})).toBeTruthy();
    fireEvent.change(dialog.getByRole('searchbox'), {target: {value: '49999'}});
    fireEvent.click(dialog.getByRole('button', {name: 'Mirror 49999 My coatings'}));
    expect(assign).toHaveBeenCalledWith('user/49999');
});

it('targets the chosen design side for a project row and a newly opened file', async () => {
    const { assign, catalog, open } = mount();
    open('designs');
    const dialog = () => within(screen.getByRole('dialog'));
    fireEvent.click(dialog().getByRole('button', {name: w.rearFace}));
    fireEvent.click(dialog().getByRole('button', {name: 'Mirror Optics/A'}));
    expect(assign).toHaveBeenCalledWith('project/abc/back');
    open('designs');
    fireEvent.click(dialog().getByRole('button', {name: w.openTfs}));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('file/f/front'));
    expect(catalog.loadLibrary).not.toHaveBeenCalled();
});
