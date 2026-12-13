import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeDefaultDesign, type SavedDesign } from '../../utils/io/newDesign.js';
import { makeCoatingEntry } from '../../utils/coatingLibrary/entryModel.js';
import { initCatalogs } from '../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../utils/materials/designMaterials.js';
import { coatingSources, importedCoatingSources, projectCoatingId, type CoatingSource } from '../coatingChooser/coatingSources.js';
import { useCoatingSources } from '../coatingChooser/coatingSourcesHook.js';
import { projectCoatingRow } from '../coatingChooser/projectCoatingBrowser.js';
import { prepareFaceCoatings } from './coatingSourcesFaces.js';
import { buildAppearanceRequest } from './optics.js';

const film = (material: string, thickness: number) => ({ material, thickness });
const record = (n: number) => ({ id: 'Glass', name: 'Glass', formulaNum: -1, tabData: [[400, n, 0], [800, n, 0]] });
const sample: SavedDesign = { ...makeDefaultDesign('Sample', 'sample'), incidentMedium: 'Air', exitMedium: 'Water',
    frontLayers: [film('TiO2', 53), film('MgF2', 98)], backLayers: [film('SiO2', 68), film('Ta2O5', 50)] };
const findSource = (sources: CoatingSource[]) => (id: string) => sources.find(source => source.id === id);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); initCatalogs({}); });

it('exposes current and symmetric stacks in order of incidence from outside', () => {
    const [front, back, bare] = coatingSources(sample, [], [], []);
    expect(front!.design.frontLayers).toEqual(sample.frontLayers);
    expect(back!.design.frontLayers).toEqual([...sample.backLayers].reverse());
    expect(back!.design.incidentMedium).toBe('Water');
    expect(bare!.design.frontLayers).toEqual([]);
    const symmetric = { ...sample, surfaceMode: 'symmetric', backLayers: [] };
    expect(coatingSources(symmetric, [], [], [])[1]!.design.frontLayers).toEqual(sample.frontLayers);
});

it('applies builtin and user library recipes in deposition order to the current substrate', () => {
    const entry = makeCoatingEntry({ id: 'ar', name: 'Two layers', substrate: 'Silicon', layers: sample.frontLayers });
    const [builtin, user] = coatingSources(sample, [entry], [entry], []).slice(3);
    expect([builtin!.id, user!.id]).toEqual(['builtin/ar', 'user/ar']);
    expect(user!.design.frontLayers.map(l => l.material)).toEqual(['MgF2', 'TiO2']);
    expect(user!.design.substrate).toEqual(sample.substrate);
    expect(user!.design).toBe(user!.design);
    expect(sample.frontLayers.map(l => l.material)).toEqual(['TiO2', 'MgF2']);
});

it('keeps distinct film and substrate definitions even when files use the same local catalog ids', () => {
    const shared = 'lab:Glass';
    const plate = { ...sample, substrate: { material: shared, thickness: 3 }, materials: { [shared]: record(1.52) } };
    const source = { ...sample, frontLayers: [film('shifted', 41)], backLayers: [film(shared, 63), film('TiO2', 32)],
        materials: { [shared]: record(1.87), shifted: { shiftOf: shared, dn: 0.1 } } };
    const before = JSON.stringify([plate, source]);
    const [front, back] = importedCoatingSources(plate, { id: 'file1', name: 'Mirror', design: source });
    expect(front!.name).toBe('Mirror');
    expect(front!.id).not.toBe(back!.id);
    const lookup = designMaterialLookup(front!.design);
    expect(lookup(front!.design.frontLayers[0]!.material).getNK(550)[0]).toBeCloseTo(1.97);
    expect(lookup(front!.design.substrate?.material).getNK(550)[0]).toBeCloseTo(1.52);
    expect(back!.design.frontLayers.map(l => l.thickness)).toEqual([32, 63]);
    expect(JSON.stringify([plate, source])).toBe(before);
});

it('retains unresolved film ids as errors when the sample carries a definition with the same name', () => {
    const shared = 'lab:Glass';
    const plate = { ...sample, substrate: { material: shared, thickness: 3 }, materials: { [shared]: record(1.52) } };
    const source = { ...sample, frontLayers: [film(shared, 80)] };
    const [coating] = importedCoatingSources(plate, { id: 'other', name: 'Outside', design: source });
    expect(() => designMaterialLookup(coating!.design)(coating!.design.frontLayers[0]!.material)).toThrow(shared);
});

it('imports both file stacks into the window, preserves them across remount, and scopes them to the sample', async () => {
    const active = makeDefaultDesign('Reference plate', 'local-plate');
    const other = makeDefaultDesign('Separate sample', 'local-other');
    const importTfs = vi.fn().mockResolvedValue({ success: true, fileName: 'External mirror', design: sample });
    const listCoatings = vi.fn().mockResolvedValue({ success: true, presets: [
        { name: 'Silver', record: { name: 'Silver', layers: [film('Ag', 80)] } },
    ] });
    vi.stubGlobal('electronAPI', { importTfs, listCoatings });
    const mount = () => renderHook(({ design }) => useCoatingSources(design, 'Read failed'), { initialProps: { design: active } });
    const first = mount();
    await act(async () => { await first.result.current.importTfs(); });
    expect(listCoatings).not.toHaveBeenCalled();
    act(() => {
        first.result.current.loadLibrary();
        first.result.current.loadLibrary();
    });
    expect(first.result.current.libraryLoading).toBe(true);
    await waitFor(() => expect(first.result.current.sources.some(s => s.kind === 'user' && s.name === 'Silver')).toBe(true));
    expect(first.result.current.libraryLoading).toBe(false);
    expect(listCoatings).toHaveBeenCalledTimes(1);
    const imported = first.result.current.sources.filter(s => s.kind === 'file');
    expect(imported.map(s => s.side)).toEqual(['front', 'back']);
    expect(imported.map(s => s.name)).toEqual(['External mirror', 'External mirror']);
    first.unmount();
    const second = mount();
    expect(second.result.current.sources.some(s => s.kind === 'user')).toBe(false);
    expect(second.result.current.sources.filter(s => s.kind === 'file').map(s => s.id)).toEqual(imported.map(s => s.id));
    second.rerender({ design: other });
    expect(second.result.current.sources.some(s => s.kind === 'file')).toBe(false);
    second.rerender({ design: active });
    expect(second.result.current.sources.filter(s => s.kind === 'file')).toHaveLength(2);
    expect(importTfs).toHaveBeenCalledTimes(1);
});

it('searches duplicate project names by their relative paths without reading unused coatings', () => {
    const shared = 'lab:Glass';
    const plate = { ...sample, substrate: { material: shared, thickness: 3 }, materials: { [shared]: record(1.52) } };
    const readFolders = vi.fn(() => [{ id: 'film1', name: 'Mirror' }]);
    const readLayers = vi.fn(() => [film(shared, 63), film('TiO2', 32)]);
    const readUnused = vi.fn(() => sample);
    const used = { ...sample, materials: { [shared]: record(1.87) }, get backLayers() { return readLayers(); } };
    const folders = [
        { id: 'Coatings/Test', get items() { return readFolders(); } },
        { id: 'Archive', items: [{ id: 'film2', name: 'Mirror' }] },
        { id: 'Archive/Linked', items: [{ id: 'film1', name: 'Mirror' }] },
    ];
    const projects = { folders, designs: { film1: used, get film2() { return readUnused(); } } };
    const hook = renderHook(() => useCoatingSources(plate, 'Read failed', projects));
    const { getSource, projectBrowser } = hook.result.current;
    expect(readFolders).not.toHaveBeenCalled();
    const matchingRows = (query: string) => projectBrowser.projectFolders(query)
        .flatMap(folder => folder.items.map(item => projectCoatingRow(folder.id, item)));
    const matches = matchingRows(' MIRROR ');
    expect(matches.map(row => row.folderPath)).toEqual(['Coatings/Test', 'Archive', 'Archive/Linked']);
    expect(new Set(matches.map(row => row.id)).size).toBe(3);
    expect(matchingRows('archive/linked')).toEqual([matches[2]]);
    expect(readFolders).toHaveBeenCalledTimes(1);
    expect(readUnused).not.toHaveBeenCalled();

    const id = projectCoatingId(matches[0]!, 'back');
    const source = getSource(id)!;
    expect(source).toMatchObject({ kind: 'project', side: 'back', name: 'Mirror', folderPath: 'Coatings/Test' });
    expect(getSource(id)).toBe(source);
    expect(readLayers).not.toHaveBeenCalled();
    const { design } = source;
    const lookup = designMaterialLookup(design);
    expect(design.frontLayers.map(layer => layer.thickness)).toEqual([32, 63]);
    expect(lookup(design.frontLayers[1]!.material).getNK(550)[0]).toBeCloseTo(1.87);
    expect(lookup(design.substrate!.material).getNK(550)[0]).toBeCloseTo(1.52);
    expect(readLayers).toHaveBeenCalledTimes(1);
    expect(readUnused).not.toHaveBeenCalled();
});

it('resolves a project assignment from the current working copy and reports a removed row', () => {
    const folders = [{ id: 'Coatings', name: 'Coatings', items: [{ id: 'source', name: 'Mirror' }] }];
    const projects = { folders, designs: { source: { ...sample, frontLayers: [film('TiO2', 40)] } } };
    const hook = renderHook(({ projects }) => useCoatingSources(sample, 'Read failed', projects), { initialProps: { projects } });
    const row = projectCoatingRow(folders[0]!.id, folders[0]!.items[0]!);
    const id = projectCoatingId(row, 'front');
    expect(hook.result.current.getSource(id)?.design.frontLayers[0]?.thickness).toBe(40);
    const changed = { ...projects, designs: { source: { ...sample, frontLayers: [film('TiO2', 108)] } } };
    hook.rerender({ projects: changed });
    expect(hook.result.current.getSource(id)?.design.frontLayers[0]?.thickness).toBe(108);
    hook.rerender({ projects: { ...changed, folders: [] } });
    expect(hook.result.current.getSource(id)).toBeUndefined();
});

it('leaves the selected sources available on picker cancellation and reports an invalid design', async () => {
    const importTfs = vi.fn().mockResolvedValueOnce({ success: false, canceled: true })
        .mockResolvedValueOnce({ success: false, error: 'Invalid substrate' });
    vi.stubGlobal('electronAPI', { importTfs });
    const plate = makeDefaultDesign('Read errors', 'picker-errors');
    const hook = renderHook(() => useCoatingSources(plate, 'Read failed'));
    await act(async () => { await hook.result.current.importTfs(); });
    expect(hook.result.current.error).toBeNull();
    await act(async () => { await hook.result.current.importTfs(); });
    expect(hook.result.current.error).toBe('Invalid substrate');
    expect(hook.result.current.sources.some(s => s.kind === 'file')).toBe(false);
});

it('evaluates a transferred back recipe and a bare rear in the media of the receiving analytical faces', () => {
    const plate = { ...sample, exitMedium: 'SiO2' };
    const prepared = prepareFaceCoatings(plate, findSource(coatingSources(plate, [], [], [])), { front: 'back', back: 'bare' }, null);
    expect(prepared.missing).toBe(false);
    const request = buildAppearanceRequest(prepared.design, prepared.extras, 3);
    const evaluated = request.payload.designs;
    const front = evaluated[request.faceIndices[0]!]!, back = evaluated[request.faceIndices[1]!]!;
    expect(front.incidentMedium).toBe('Air');
    expect(front.frontLayers.map(l => l.material)).toEqual(['Ta2O5', 'SiO2']);
    expect(back.incidentMedium).toBe('SiO2');
    expect(back.frontLayers).toEqual([]);
    expect(evaluated[request.plateIndex!]).toMatchObject({ incidentMedium: 'Air', exitMedium: 'SiO2', backLayers: [] });
});

it('combines two files with the same film id and different optical constants on opposite faces', () => {
    const shared = 'lab:Glass';
    const files = [1.71, 2.03].map((n, i) => ({ id: String(i), name: 'Film', design: { ...sample,
        materials: { [shared]: record(n) }, frontLayers: [film(shared, 80)] } }));
    const sources = coatingSources(sample, [], [], files);
    const prepared = prepareFaceCoatings(sample, findSource(sources), { front: 'file/0/front', back: 'file/1/front' }, null);
    const lookup = designMaterialLookup(prepared.design);
    expect(lookup(prepared.design.frontLayers[0]!.material).getNK(550)[0]).toBeCloseTo(1.71);
    expect(lookup(prepared.design.backLayers[0]!.material).getNK(550)[0]).toBeCloseTo(2.03);
});

it('keeps the plate stacks intact and evaluates the rim from outside and inside the glass', () => {
    const plate = { ...sample, exitMedium: 'SiO2' };
    const lookup = findSource(coatingSources(plate, [], [], []));
    const assign = (rim: string) => prepareFaceCoatings(plate, lookup, { rim }, null);
    const coating = assign('back');
    expect(coating.design).toBe(plate);
    expect([...coating.faceSlots]).toEqual([['rim', 0]]);
    const request = buildAppearanceRequest(coating.design, coating.extras, 1);
    const index = request.faceIndices[3]!;
    const [external, internal] = request.payload.designs.slice(index, index + 2);
    expect(external).toMatchObject({ incidentMedium: 'Air', frontLayers: [...plate.backLayers].reverse() });
    expect(internal).toMatchObject({ incidentMedium: plate.substrate!.material, frontLayers: plate.backLayers });
    expect(request.payload.evalModes.slice(-2)).toEqual(['platePaths', 'platePaths']);
    expect(assign('bare').extras).toHaveLength(0);
    expect(assign('ground').groundFaces).toEqual(new Set(['rim']));
    expect(assign('deleted-source').missing).toBe(true);
});

it('uses the sample incident medium around a CAD solid and shares one response for faces with the same coating', () => {
    const plate = { ...sample, exitMedium: 'SiO2' };
    const cad = { faces: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
    const prepared = prepareFaceCoatings(plate, findSource(coatingSources(plate, [], [], [])), { a: 'back', b: 'back' }, cad);
    expect(prepared.missing).toBe(false);
    expect(prepared.extras).toHaveLength(1);
    expect([...prepared.faceSlots]).toEqual([['a', 0], ['b', 0]]);
    const request = buildAppearanceRequest(prepared.design, prepared.extras);
    const extra = request.payload.designs[request.faceIndices[3]!]!;
    expect(extra.incidentMedium).toBe('Air');
    expect(extra.frontLayers.map(l => l.material)).toEqual(['Ta2O5', 'SiO2']);
    expect(request.payload.designs[request.faceIndices[1]!]!.incidentMedium).toBe('Air');
    expect(prepareFaceCoatings(plate, () => undefined, { b: 'deleted-source' }, cad).missing).toBe(true);
});

it('uses the polished bare spectrum in the receiving medium for a ground face', () => {
    const plate = { ...sample, exitMedium: 'SiO2' };
    const getSource = findSource(coatingSources(plate, [], [], []));
    const ground = prepareFaceCoatings(plate, getSource, { back: 'ground' }, null);
    const polished = prepareFaceCoatings(plate, getSource, { back: 'bare' }, null);
    expect(ground.missing).toBe(false);
    expect(ground.design).toEqual(polished.design);
    expect([...ground.groundFaces]).toEqual(['back']);

    const cad = { faces: [{ id: 'a' }, { id: 'b' }] };
    const prepared = prepareFaceCoatings(plate, () => undefined, { a: 'ground', other: 'ground' }, cad);
    expect(prepared.missing).toBe(false);
    expect(prepared.extras).toHaveLength(0);
    expect([...prepared.groundFaces]).toEqual(['a']);
});
