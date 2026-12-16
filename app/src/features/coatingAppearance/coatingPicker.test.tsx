import { fireEvent, render, screen, within, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import en from '../../constants/locales/en.js';
import { getPalette } from '../../constants/colorPalettes.js';
import type { CoatingPreviewDestination } from '../coatingChooser/coatingStackPreview.js';
import { projectCoatingBrowser, projectCoatingRow } from '../coatingChooser/projectCoatingBrowser.js';
import { projectCoatingId, type CoatingSource } from '../coatingChooser/coatingSources.js';
import { CoatingControls } from './appearanceInspector.js';
import { CoatingPicker } from './coatingPicker.js';

const projectBrowser = projectCoatingBrowser([
    { id: 'Optics', name: 'Optics', expanded: true, items: [] },
    { id: 'Optics/A', name: 'A', expanded: true, items: [{ id: 'mirror', name: 'Mirror' }] },
]);
const row = projectCoatingRow('Optics/A', { id: 'mirror', name: 'Mirror' });
const w = en.coatingAppearance;
const chooser = en.coatingChooser;
vi.mock('../coatingChooser/coatingStackPreview.js', () => ({
    CoatingStackPreview: ({ source: selected, destination }: { source?: CoatingSource; destination?: CoatingPreviewDestination }) =>
        <output data-exterior={destination?.exterior} data-black-backing={destination?.blackBacking}>{selected?.id}</output>,
}));
const source = (id: string, name: string, kind: CoatingSource['kind'], side?: 'front' | 'back'): CoatingSource =>
    ({ id, name, kind, side, get design(): never { throw new Error('Browsing evaluated a stack'); } });
beforeAll(() => {
    if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);

function mount(sources: CoatingSource[] = [], useControls = false, value: string | null = 'bare') {
    const assign = vi.fn();
    const files = [source('file/f/front','Lens','file','front'), source('file/f/back','Lens','file','back')];
    const catalog = { sources, getSource: (id: string) => id.startsWith(row.id + '/')
        ? source(id, 'Mirror', 'project', id.endsWith('back') ? 'back' : 'front') : sources.find(s => s.id === id), loadLibrary: vi.fn(),
        importTfs: vi.fn(async () => { sources.push(...files); return files; }),
        projectBrowser, libraryLoading: false, error: null };
    const props = { t: en, c: getPalette(), catalog, assign };
    render(useControls ? <CoatingControls {...props} cad={null} assignments={{}}
        exterior="H2O" blackBacking/>
        : <CoatingPicker {...props} label={w.rearFace} value={value}/>);
    const trigger = screen.getByLabelText(w.rearFace) as HTMLSelectElement;
    const open = (id: string) => fireEvent.change(trigger, {target: {value: id}});
    return { assign, catalog, trigger, open };
}

it('keeps the face menu short and pages library names without resolving coatings', () => {
    const n = 50_000;
    const { assign, catalog, trigger, open } = mount(Array.from({ length: n }, (_, i) => source('user/' + i, 'Mirror ' + i, 'user')));
    expect(Array.from(trigger.options, option => option.value)).toEqual([
        'front', 'back', 'bare', 'ground', 'blackened', 'library', 'designs',
    ]);
    expect(screen.queryByTitle(w.previewOrChangeCoating)).toBeNull();
    expect(catalog.loadLibrary).not.toHaveBeenCalled();
    open('library');
    expect(catalog.loadLibrary).toHaveBeenCalledOnce();
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: /Other/ }));
    expect(dialog.getAllByRole('button', {name: /Mirror/})).toHaveLength(32);
    fireEvent.click(dialog.getByRole('button', {name: en.opticalEval.measurement.nextPage}));
    expect(dialog.getByRole('button', {name: 'Mirror 32'})).toBeTruthy();
    fireEvent.change(dialog.getByRole('searchbox'), {target: {value: '49999'}});
    fireEvent.click(dialog.getByRole('button', {name: 'Mirror 49999'}));
    expect(assign).not.toHaveBeenCalled();
    expect(dialog.getByText('user/49999').tagName).toBe('OUTPUT');
    fireEvent.click(dialog.getByRole('button', {name: en.coatingLibrary.apply}));
    expect(assign).toHaveBeenCalledWith('user/49999');
});

it.each([
    source('builtin/b', 'Built-in mirror', 'builtin'),
    source('user/u', 'My mirror', 'user'),
    source(projectCoatingId(row, 'back'), 'Mirror', 'project', 'back'),
    source('file/f/back', 'Imported mirror', 'file', 'back'),
])('reopens the assigned $kind coating with its stack already previewed', assigned => {
    const { assign, trigger } = mount([assigned], false, assigned.id);
    const reopen = screen.getByRole('button', { name: `${w.previewOrChangeCoating} (${w.rearFace})` });
    fireEvent.click(reopen);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(assigned.id).tagName).toBe('OUTPUT');
    fireEvent.click(dialog.getByRole('button', { name: en.riiDatabase.cancel }));
    expect(trigger.value).toBe(assigned.id);
    expect(assign).not.toHaveBeenCalled();
});

it('allows replacing the previewed library assignment with a project stack', () => {
    const assigned = source('user/u', 'My mirror', 'user');
    const { assign } = mount([assigned], false, assigned.id);
    fireEvent.click(screen.getByTitle(w.previewOrChangeCoating));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: chooser.tfsDesigns }));
    fireEvent.click(dialog.getByRole('button', { name: 'Mirror Optics/A' }));
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: en.coatingLibrary.apply }));
    expect(assign).toHaveBeenCalledWith(projectCoatingId(row, 'front'));
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('assigns the bare ground-glass finish to the chosen face directly', () => {
    const { assign, catalog } = mount([], true);
    const front = screen.getByLabelText(w.frontFace);
    const option = within(front).getByRole<HTMLOptionElement>('option', { name: w.groundGlass });
    fireEvent.change(front, { target: { value: option.value } });
    expect(assign).toHaveBeenCalledWith(['front'], 'ground');
    expect(catalog.loadLibrary).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
    [w.frontFace, 'front'], [w.rearFace, 'back'], [w.rim, 'rim'],
])('uses the common exterior medium and backing for the %s', (label, id) => {
    const { assign } = mount([], true);
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'designs' } });
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Mirror Optics/A' }));
    const preview = dialog.getByText(projectCoatingId(row, 'front'));
    expect(preview.getAttribute('data-exterior')).toBe('H2O');
    expect(preview.getAttribute('data-black-backing')).toBe('true');
    fireEvent.click(dialog.getByRole('button', { name: en.coatingLibrary.apply }));
    expect(assign).toHaveBeenCalledWith([id], projectCoatingId(row, 'front'));
});

it('targets the chosen design side for a project row and a newly opened file', async () => {
    const files = Array.from({ length: 40 }, (_, i) =>
        (['front', 'back'] as const).map(side => source(`file/${i}/${side}`, `Saved ${i}`, 'file', side))).flat();
    const { assign, catalog, open } = mount(files);
    open('designs');
    const dialog = () => within(screen.getByRole('dialog'));
    fireEvent.click(dialog().getByRole('button', {name: 'Mirror Optics/A'}));
    fireEvent.click(dialog().getByRole('button', {name: en.coatingLibrary.sideBack}));
    expect(dialog().getByText(projectCoatingId(row, 'back'))).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(dialog().getByRole('button', {name: en.coatingLibrary.apply}));
    expect(assign).toHaveBeenCalledWith(projectCoatingId(row, 'back'));
    open('designs');
    fireEvent.click(dialog().getByRole('button', {name: chooser.openTfs}));
    await waitFor(() => expect(dialog().getByText('file/f/front')).toBeTruthy());
    expect(dialog().getByRole('button', {name: 'Lens', pressed: true})).toBeTruthy();
    expect(dialog().getByText('33–41 / 41')).toBeTruthy();
    expect(assign).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog().getByRole('button', {name: en.coatingLibrary.apply}));
    expect(assign).toHaveBeenCalledWith('file/f/front');
    expect(catalog.loadLibrary).not.toHaveBeenCalled();
});

it('discards an unapplied candidate when switching libraries, canceling or pressing Escape', () => {
    const { assign, open } = mount([source('builtin/mirror', 'Mirror', 'builtin')]);
    open('library');
    const dialog = () => within(screen.getByRole('dialog'));
    fireEvent.click(dialog().getByRole('button', {name: /Other/}));
    fireEvent.click(dialog().getByRole('button', {name: 'Mirror'}));
    fireEvent.click(dialog().getByRole('button', {name: chooser.tfsDesigns}));
    expect((dialog().getByRole('button', {name: en.coatingLibrary.apply}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog().getByRole('button', {name: 'Mirror Optics/A'}));
    fireEvent.click(dialog().getByRole('button', {name: en.riiDatabase.cancel}));
    open('library');
    expect((dialog().getByRole('button', {name: en.coatingLibrary.apply}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dialog().getByRole('button', {name: /Other/}));
    fireEvent.click(dialog().getByRole('button', {name: 'Mirror'}));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', {cancelable: true}));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(assign).not.toHaveBeenCalled();
});
