import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import en from '../../constants/locales/en.js';
import type { Folder } from '../../hooks/projectTreeLoad.js';
import { useCoatingSources } from './coatingSourcesHook.js';
import { CoatingChooserProjects } from './CoatingChooserProjects.js';
import { projectCoatingBrowser, projectCoatingRow } from './projectCoatingBrowser.js';
import { projectCoatingId } from './coatingSources.js';
import { makeDefaultDesign } from '../../utils/io/newDesign.js';

afterEach(cleanup);

const mirror = { id: 'mirror-id', name: 'Mirror' };
const folder = (id: string, name: string, items: Folder['items'] = []): Folder => ({ id, name, items });
const props = { c: getPalette(), t: en, query: '', side: 'front' as const };
const button = (name: string) => screen.getByRole('button', { name });

it('uses nested Explorer folders, retains empty folders, and selects linked copies by their own paths', () => {
    const folders = [
        folder('Optics', 'Optics'), folder('Optics/Run', 'Run'), folder('Optics/Run/Mirrors', 'Mirrors', [mirror]),
        folder('Optics/Run/Empty', 'Empty'), folder('Archive', 'Archive'), folder('Archive/Mirrors', 'Mirrors', [mirror]),
    ];
    const projectBrowser = projectCoatingBrowser(folders);
    const onSelect = vi.fn();
    render(<CoatingChooserProjects {...props} catalog={{ projectBrowser }} onSelect={onSelect}/>);
    expect(screen.queryByRole('button', { name: 'Run 1' })).toBeNull();
    fireEvent.click(button('Optics 1'));
    fireEvent.click(button('Run 1'));
    expect(button('Empty 0')).toBeDisabled();
    fireEvent.click(button('Mirrors 1'));
    fireEvent.click(button('Mirror Optics/Run/Mirrors'));
    fireEvent.click(button('Archive 1'));
    const archived = screen.getByTitle('Archive/Mirrors');
    fireEvent.click(archived);
    fireEvent.click(button('Mirror Archive/Mirrors'));
    expect(onSelect.mock.calls).toEqual([
        [projectCoatingId(projectCoatingRow('Optics/Run/Mirrors', mirror), 'front')],
        [projectCoatingId(projectCoatingRow('Archive/Mirrors', mirror), 'front')],
    ]);
});

it('reveals matching paths by design or folder name and restores browsing expansion after search', () => {
    const projectBrowser = projectCoatingBrowser([
        folder('Optics', 'Optics'), folder('Optics/Run', 'Run', [mirror]),
        folder('Optics/Run/Empty', 'Empty'), folder('Archive', 'Archive', [{ id: 'ar', name: 'Broadband AR' }]),
    ]);
    const base = { ...props, catalog: { projectBrowser }, onSelect: vi.fn() };
    const { rerender } = render(<CoatingChooserProjects {...base}/>);
    fireEvent.click(button('Optics 1'));
    rerender(<CoatingChooserProjects {...base} query=" MIRROR "/>);
    expect(button('Mirror Optics/Run')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Empty 0' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive 1' })).toBeNull();
    rerender(<CoatingChooserProjects {...base} query={'optics\\run'}/>);
    expect(button('Empty 0')).toBeVisible();
    expect(button('Mirror Optics/Run')).toBeVisible();
    rerender(<CoatingChooserProjects {...base} query="empty"/>);
    expect(button('Optics 0')).toBeVisible();
    expect(button('Empty 0')).toBeVisible();
    rerender(<CoatingChooserProjects {...base}/>);
    expect(button('Optics 1')).toHaveAttribute('aria-expanded', 'true');
    expect(button('Run 1')).toHaveAttribute('aria-expanded', 'false');
});

it('reveals an assigned design beyond the first page, preserving visible nodes and expansion on side changes', () => {
    const items = Array.from({ length: 50_123 }, (_, i) => ({ id: `item/${i}`, name: `Design ${i}` }));
    const selected = projectCoatingRow('Optics/Run', items.at(-1)!);
    const projectBrowser = projectCoatingBrowser([
        folder('Optics', 'Optics'), folder('Optics/Run', 'Run', items), folder('Z Empty', 'Z Empty'),
    ]);
    const onSelect = vi.fn();
    const base = { ...props, catalog: { projectBrowser }, onSelect };
    const { rerender } = render(<CoatingChooserProjects {...base} selectedId={projectCoatingId(selected, 'front')}/>);
    const design = button('Design 50122 Optics/Run');
    const list = within(screen.getByRole('group', { name: en.coatingChooser.projectDesigns }));
    expect(list.getAllByRole('button').length).toBeLessThanOrEqual(33);
    expect(design).toHaveAttribute('aria-pressed', 'true');
    const continuation = button(`Optics/Run ${items.length.toLocaleString()}`);
    expect(continuation).toHaveAttribute('aria-expanded', 'true');
    rerender(<CoatingChooserProjects {...base} side="back" selectedId={projectCoatingId(selected, 'back')}/>);
    expect(button('Design 50122 Optics/Run')).toBe(design);
    expect(button(`Optics/Run ${items.length.toLocaleString()}`)).toBe(continuation);
    fireEvent.click(design);
    expect(onSelect).toHaveBeenCalledWith(projectCoatingId(selected, 'back'));
    fireEvent.click(continuation);
    expect(list.queryByRole('button', { name: 'Design 50122 Optics/Run' })).toBeNull();
    expect(button('Z Empty 0')).toBeVisible();
});

it('pages and searches names without reading a saved design or calling the source resolver', () => {
    const sample = makeDefaultDesign('Sample', 'sample');
    const read = vi.fn(() => sample);
    const projects = {
        folders: [{ ...folder('Optics', 'Optics', Array.from({ length: 80 }, (_, i) => ({
            ...mirror, name: `Mirror ${i}`,
        }))), expanded: true }],
        designs: { get [mirror.id]() { return read(); } },
    };
    const onSelect = vi.fn();
    function Browser({ query }: { query: string }) {
        const catalog = useCoatingSources(sample, 'Failed', projects);
        return <CoatingChooserProjects {...props} query={query} catalog={catalog} onSelect={onSelect}/>;
    }
    const { rerender } = render(<Browser query=""/>);
    fireEvent.click(button(en.opticalEval.measurement.nextPage));
    expect(button('Mirror 31 Optics')).toBeVisible();
    rerender(<Browser query="Mirror 79"/>);
    fireEvent.click(button('Mirror 79 Optics'));
    expect(read).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledOnce();
});
