import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../../constants/locales/en.js';
import { getPalette } from '../../../../constants/colorPalettes.js';
import { makeDefaultDesign } from '../../../../utils/io/newDesign.js';
import { keepRemovedMaterials } from '../../../../utils/materials/keepRemovedMaterials.js';
import { getCatalog, initCatalogs } from '../../../../utils/materials/catalogManager.js';
import { materialEditorSession, probeSession } from './sessionState.js';
import { MaterialEditor } from './MaterialEditor.js';

const current = vi.hoisted(() => ({ design: {} }));
vi.mock('../../../../state/DesignContext.js', () => ({
    useDesign: () => ({ ...current, designs: {}, hasActiveDesign: true }),
}));
vi.mock('./materialChart.js', () => ({
    clearMaterialChart: vi.fn(), drawIndexChart: vi.fn(), drawResidualChart: vi.fn(),
}));

const me = en.materialEditor;
const glass = { id: 'glass:1', name: 'Test glass', formulaNum: -1, lambdaMin: 0.4, lambdaMax: 0.8,
    tabData: [[400, 1.53, 0], [600, 1.51, 0], [800, 1.5, 0]] };
const id = 'lab:glass:1';
const frozen = { ...glass, name: 'Saved glass', frozen: true, catalogUid: 'uid-lab',
    tabData: [[400, 1.8, 0], [600, 1.7, 0], [800, 1.6, 0]] };

afterEach(() => {
    cleanup();
    materialEditorSession.reset();
    probeSession.reset();
    initCatalogs();
});

function catalog(key = 'lab', count = 0) {
    const materials = Object.fromEntries(Array.from({ length: count }, (_, i) =>
        ['a' + i, { ...glass, id: 'a' + i, name: 'A' + i }]));
    materials[glass.id] = structuredClone(glass);
    return { id: key, name: key, source: 'user', uid: 'uid-' + key, materials };
}

function select(material: string, record?: typeof frozen) {
    current.design = { frontLayers: [{ material }], materials: record ? { [material]: record } : {} };
    render(<MaterialEditor c={getPalette()} t={en} />);
    fireEvent.change(screen.getByLabelText(me.catalogLabel), { target: { value: 'design' } });
    fireEvent.change(screen.getByPlaceholderText(me.searchPlaceholder), { target: { value: material } });
    fireEvent.click(screen.getByRole('listitem'));
}

function edit() {
    fireEvent.click(screen.getByRole('button', { name: me.editInCatalog }));
    expect(materialEditorSession.peek(null)).toMatchObject({ query: '', catFilter: 'lab',
        editDraft: { catalogId: 'lab', originalId: glass.id, name: glass.name, isNew: false } });
}

it('reveals the exact writable entry in a long catalog even with matching names and a search', () => {
    initCatalogs({ other: catalog('other'), lab: catalog('lab', 100) });
    select(id);
    edit();
    expect(within(screen.getByRole('list')).getByText(glass.name)).toBeTruthy();
    expect(screen.getByRole('list').scrollTop).toBeGreaterThan(0);
});

it('edits the catalog entry while leaving the frozen values in the design', () => {
    initCatalogs({ lab: catalog() });
    const saved = structuredClone(frozen);
    select(id, saved);
    expect(screen.getByText(me.designMaterialFrozen)).toBeTruthy();
    edit();
    expect(materialEditorSession.peek(null).editDraft?.rows[0]?.n).toBe('1.53');
    expect(saved).toEqual(frozen);
});

it('does not open a foreign frozen source with identical optical data', () => {
    initCatalogs({ lab: catalog() });
    select(id, { ...frozen, tabData: glass.tabData, catalogUid: 'elsewhere' });
    expect(screen.queryByRole('button', { name: me.editInCatalog })).toBeNull();
    expect(screen.getByRole('button', { name: me.copyToCatalog })).toBeTruthy();
});

it('keeps frozen definitions when deleting a catalog material', () => {
    const base = { ...makeDefaultDesign('Mirror'), incidentMedium: id };
    const locked = { ...base, materials: { [id]: frozen } };
    const legacy = { ...base, materials: { [id]: { ...frozen, catalogUid: undefined } } };
    const removed = { ...glass, catalogUid: frozen.catalogUid };
    const { designs, changed } = keepRemovedMaterials({ base, locked, legacy }, { [id]: removed });
    expect(changed).toEqual(['base']);
    expect(designs.base?.materials?.[id]).toEqual(removed);
    expect(designs.locked).toBe(locked);
    expect(designs.legacy).toBe(legacy);
});

it.each(['missing', 'conflicting'])('copies the displayed definition for a %s source', kind => {
    initCatalogs({ lab: catalog() });
    select(kind === 'missing' ? 'missing:glass:1' : id, { ...frozen, catalogUid: 'elsewhere' });
    if (kind === 'missing') expect(screen.getByText(me.designMaterialAbsent)).toBeTruthy();
    expect(screen.queryByRole('button', { name: me.editInCatalog })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: me.copyToCatalog }));
    const { query, editDraft } = materialEditorSession.peek(null);
    expect(query).toBe('');
    expect(editDraft?.catalogId).toBe('lab');
    const copy = getCatalog('lab')!.materials[editDraft!.id]!;
    expect(copy.tabData).toEqual(frozen.tabData);
    expect(copy.frozen).toBeUndefined();
    expect(getCatalog('lab')!.materials[glass.id]!.tabData).toEqual(glass.tabData);
});

it('does not reconnect an embedded definition to a new copy that would reuse its missing ID', () => {
    initCatalogs({ lab: catalog() });
    select('lab:Glass', { ...frozen, frozen: false, id: 'Glass', name: 'Glass' });
    fireEvent.click(screen.getByRole('button', { name: me.copyToCatalog }));
    expect(materialEditorSession.peek(null).editDraft?.id).toBe('Glass_2');
    expect(getCatalog('lab')!.materials.Glass).toBeUndefined();
});

it('offers a new destination when copying a built-in with no user catalogs', () => {
    initCatalogs();
    select('BK7');
    expect(screen.queryByRole('button', { name: me.editInCatalog })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: me.copyToCatalog }));
    expect(screen.getByText(me.importTargetNew)).toBeTruthy();
});
