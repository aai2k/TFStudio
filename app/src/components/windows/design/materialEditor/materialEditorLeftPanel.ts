/**
 * Material Editor: the left panel (catalog selector, search and material list).
 *
 * Four stacked rows: the catalog selector with its "⋯" menu of catalog
 * actions, a search box, a result-count row carrying the Add menu, and the
 * material list. Both menus are drawn by actionMenu.js.
 *
 * Each render* function takes the editor's flat state object `s` (from
 * useMaterialEditor) and reads only the fields it needs.
 */

import { createPortal } from 'react-dom';
import { ContextMenu } from '../../../ui/ContextMenu.js';
import { useVirtualRows } from '../../../ui/virtualRows.js';
import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { DESIGN_CATALOG_ID } from '../../../../utils/materials/designCatalog.js';
import { rowButtonStyle, SelectField } from '../../analysis/chrome/controls.js';
import { dotStyle, materialField, formatNm } from './materialEditorUI.js';
import { ActionMenu } from './actionMenu.js';
import { tablerIcon } from '../../../ui/tablerIcons.js';
import { catalogLabel } from '../../../materials/catalogLabel.js';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import type en from '../../../../constants/locales/en.js';
import type { MaterialDraft } from './materialDraft.js';
import type { EditorColors } from './materialEditorUI.js';
import type { Catalog } from '../../../../utils/materials/catalogManager/state.js';
declare const React: typeof import('react');
type Material = NonNullable<Parameters<typeof resolveColor>[0]> & { id: string; name?: string; lambdaMin?: number; lambdaMax?: number };
type State = { c: EditorColors & { hover: string; error: string }; me: typeof en.materialEditor; units: typeof en.units; currentCatalog: Catalog | null;
    isUserCatalog: boolean; importing: boolean; catFilter: string; catalogOptions: { id: string; label: string }[]; query: string; setQuery: (query: string) => void;
    results: { catalogId: string; catalogName: string; material: Material; selectionId?: string }[]; editDraft: MaterialDraft | null; selectedId: string | null;
    menuOpen: boolean; addMenuOpen: boolean; setMenuOpen: Dispatch<SetStateAction<boolean>>; setAddMenuOpen: Dispatch<SetStateAction<boolean>>;
    menuTriggerRef: RefObject<HTMLButtonElement | null>; addMenuTriggerRef: RefObject<HTMLButtonElement | null>;
    notification: { type: string; msg: string } | null; setShowRii: (show: boolean) => void; handleCatalogChange: (id: string) => void;
    handleCreateCatalog: () => void; handleRenameCatalog: (id: string) => void; handleDuplicateCatalog: (id: string) => void;
    handleRemoveCatalog: (id: string) => void; handleImport: () => void; handleNewMaterial: () => void; handleImportFiles: () => void;
    materialMenuItems: (catalogId: string, material: Material) => React.ComponentProps<typeof ContextMenu>['items'];
    handleSelectMaterial: (selectionId: string, catalogId: string, material: Material) => void };

const { createElement: h } = React;

const PANEL_WIDTH = 244;
const MATERIAL_ROW_HEIGHT = 41;

// The ⋯ menu: what acts on the selected catalog, under its name, then the two
// ways of making a catalog. An AGF file always becomes a catalog of its own,
// which is why it sits here and not under Add. An action that cannot apply to
// the selection is disabled rather than hidden, so the menu keeps its shape.
function catalogMenuItems(s: State) {
    const { me, currentCatalog, isUserCatalog, importing,
            handleCreateCatalog, handleRenameCatalog, handleDuplicateCatalog, handleRemoveCatalog,
            handleImport } = s;
    // The design catalog lives on the design, not in the registry: it can be
    // browsed and its materials copied out, but not renamed, duplicated or
    // deleted as a catalog.
    const isDesignCatalog = currentCatalog?.id === DESIGN_CATALOG_ID;
    const canDelete = !!currentCatalog && currentCatalog.id !== 'builtin' && !isDesignCatalog;
    return [
        { id: 'head',   header: true, label: currentCatalog ? catalogLabel(currentCatalog) : me.allCatalogs },
        { id: 'rename', icon: 'pencil',      label: me.menuRenameCatalog,    onClick: () => handleRenameCatalog(currentCatalog!.id),
          disabled: !isUserCatalog },
        { id: 'dup',    icon: 'copy-plus',   label: me.menuDuplicateCatalog, onClick: () => handleDuplicateCatalog(currentCatalog!.id),
          disabled: !currentCatalog || isDesignCatalog },
        { id: 'del',    icon: 'trash',       label: me.menuDeleteCatalog,    onClick: () => handleRemoveCatalog(currentCatalog!.id),
          disabled: !canDelete, danger: true },
        { id: 'sep',    separator: true },
        { id: 'new',    icon: 'folder-plus', label: me.menuNewEmptyCatalog,  onClick: handleCreateCatalog },
        { id: 'agf',    icon: 'folder-down', label: me.menuNewAgfCatalog,    onClick: handleImport, disabled: importing },
    ];
}

// The Add menu: every way of getting a material in. Each asks for or picks
// the catalog it adds to, so all of them work whichever catalog is selected.
function addMenuItems(s: State) {
    const { me, importing, handleNewMaterial, handleImportFiles, setShowRii } = s;
    return [
        { id: 'blank', icon: 'file-plus',   label: me.addBlankMaterial, onClick: handleNewMaterial },
        { id: 'sep',   separator: true },
        { id: 'rii',   icon: 'database',    label: me.addFromRii,       onClick: () => setShowRii(true) },
        { id: 'files', icon: 'file-import', label: me.addFromFiles,     onClick: handleImportFiles, disabled: importing },
    ];
}

function renderCatalogRow(s: State) {
    const { c, me, catFilter, handleCatalogChange, catalogOptions, currentCatalog,
            menuOpen, setMenuOpen, menuTriggerRef, setAddMenuOpen } = s;
    return h('div', { style: { position: 'relative', display: 'flex', alignItems: 'center', gap: 6, padding: '8px 8px 4px' } },
        h('span', { style: { fontSize: 11, color: c.textDim, flexShrink: 0 } }, me.catalogLabel),
        h('div', { style: { flex: 1, minWidth: 0 } },
            h(SelectField, {
                c, width: '100%', value: catFilter, onChange: handleCatalogChange, ariaLabel: me.catalogLabel,
                title: catFilter === 'all' ? me.allCatalogs : (currentCatalog ? catalogLabel(currentCatalog) : ''),
                options: catalogOptions,
            })
        ),
        h('button', {
            ref: menuTriggerRef,
            // Opening one menu shuts the other: a button pressed from the
            // keyboard sends no mouse press for the open menu to close on.
            onClick: () => { setAddMenuOpen(false); setMenuOpen(v => !v); },
            title: me.catalogMenuTip,
            'aria-expanded': menuOpen, 'aria-label': me.catalogMenuTip,
            style: rowButtonStyle(c, { active: menuOpen }),
        }, '⋯'),
        menuOpen && h(ActionMenu, { items: catalogMenuItems(s), onClose: () => setMenuOpen(false), c, triggerRef: menuTriggerRef })
    );
}

function renderSearchRow(s: State) {
    const { c, me, query, setQuery } = s;
    return h('div', { style: { padding: '4px 8px' } },
        h('input', {
            value: query, onChange: e => setQuery(e.target.value),
            placeholder: me.searchPlaceholder,
            style: { ...materialField(c), width: '100%' }
        })
    );
}

function renderCountRow(s: State) {
    const { c, me, results, addMenuOpen, setAddMenuOpen, addMenuTriggerRef, setMenuOpen } = s;
    return h('div', {
        style: { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                 gap: 6, padding: '4px 8px 6px', borderBottom: `1px solid ${c.border}` }
    },
        h('span', { style: { fontSize: 11, color: c.textDim } }, me.materialCount(results.length)),
        h('button', {
            ref: addMenuTriggerRef,
            onClick: () => { setMenuOpen(false); setAddMenuOpen(v => !v); },
            title: me.addMaterialsTip,
            'aria-expanded': addMenuOpen,
            style: rowButtonStyle(c, { active: addMenuOpen }),
        },
            tablerIcon('plus', 12),
            me.addMaterials,
            h('span', { className: addMenuOpen ? 'tf-caret tf-caret-open' : 'tf-caret', style: { backgroundColor: c.textDim } })
        ),
        addMenuOpen && h(ActionMenu, { items: addMenuItems(s), onClose: () => setAddMenuOpen(false), c, triggerRef: addMenuTriggerRef })
    );
}

// Second line of a list row: the material's own data range, plus — only while
// browsing all catalogs — the catalog it lives in, since the selector no longer
// names one in that mode.
function materialSubtitle(material: Material, catalogName: string, catFilter: string, units: typeof en.units) {
    const parts = [];
    if (material.lambdaMin && material.lambdaMax) {
        parts.push(`${formatNm(material.lambdaMin * 1000)}–${formatNm(material.lambdaMax * 1000)} ${units.nm}`);
    }
    if (catFilter === 'all' && catalogName) parts.push(catalogName);
    return parts.join(' · ');
}

type Menu = { id: string; x: number; y: number; parent: HTMLElement; ariaLabel: string;
    items: React.ComponentProps<typeof ContextMenu>['items'] };

function useMaterialRows({ results, editDraft, catFilter, query }: State) {
    const rows = useVirtualRows(results.length, MATERIAL_ROW_HEIGHT);
    const { paneRef, scrollToRow } = rows;
    React.useLayoutEffect(() => scrollToRow(0), [catFilter, query, scrollToRow]);
    const activeId = editDraft?.catalogId === catFilter ? editDraft.originalId : null;
    React.useLayoutEffect(() => {
        const pane = paneRef.current;
        if (!pane || query || !activeId) return;
        const index = results.findIndex(row => row.catalogId === catFilter && row.material.id === activeId);
        const top = index * MATERIAL_ROW_HEIGHT;
        if (index >= 0 && (top < pane.scrollTop || top + MATERIAL_ROW_HEIGHT > pane.scrollTop + pane.clientHeight)) {
            scrollToRow(index);
        }
    }, [activeId, catFilter, query, results, paneRef, scrollToRow]);
    return rows;
}

function MaterialList({ s }: { s: State }) {
    const [menu, setMenu] = React.useState<Menu | null>(null);
    const { c, me, units, results, editDraft, selectedId, handleSelectMaterial, catFilter } = s;
    const { paneRef, onScroll, first, end } = useMaterialRows(s);
    if (results.length === 0) {
        return h('div', { style: { padding: 12, color: c.textDim, fontSize: 12, textAlign: 'center' } }, me.noMaterials);
    }
    const rows = results.slice(first, end).map(({ catalogId, catalogName, material, selectionId }, index) => {
        // Design-catalog entries carry their own key: they are addressed by the
        // id the design references them under, not by the material's own id.
        const compId = selectionId || `${catalogId}:${material.id}`;
        const isActive = editDraft
            ? (editDraft.catalogId === catalogId && (editDraft.id === material.id || editDraft.originalId === material.id))
            : selectedId === compId;
        const subtitle = materialSubtitle(material, catalogLabel({ id: catalogId, name: catalogName }), catFilter, units);
        const ariaLabel = me.materialActions(material.name || material.id);
        const open = (parent: HTMLElement, x: number, y: number) =>
            setMenu({ id: compId, parent, x, y, ariaLabel, items: s.materialMenuItems(catalogId, material) });
        return h('div', {
            key: compId, role: 'listitem', 'aria-posinset': first + index + 1, 'aria-setsize': results.length,
            onContextMenu: e => {
                e.preventDefault();
                e.stopPropagation();
                open(e.currentTarget.ownerDocument.body, e.clientX, e.clientY);
            },
            onClick: () => handleSelectMaterial(compId, catalogId, material),
            style: {
                display: 'flex', alignItems: 'flex-start', gap: 7,
                height: MATERIAL_ROW_HEIGHT, padding: '5px 8px', cursor: 'pointer',
                backgroundColor: isActive ? c.accent + '33' : 'transparent',
                borderLeft: `2px solid ${isActive ? c.accent : 'transparent'}`,
            }
        },
            h('span', { style: { ...dotStyle(resolveColor(material)), marginTop: 3 } }),
            h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 } },
                h('span', {
                    style: { fontSize: 12, color: isActive ? c.accent : c.text,
                             overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
                }, material.name || material.id),
                subtitle && h('span', {
                    style: { fontSize: 10, color: c.textDim,
                             overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
                }, subtitle)
            ),
            h('button', {
                type: 'button', title: ariaLabel, 'aria-label': ariaLabel,
                'aria-haspopup': 'menu', 'aria-expanded': menu?.id === compId,
                style: {
                    ...rowButtonStyle(c, { active: menu?.id === compId }), alignSelf: 'center', padding: '1px 5px',
                    border: `1px solid ${isActive ? c.accent : c.border}`,
                },
                onClick: e => {
                    e.stopPropagation();
                    const { left, bottom } = e.currentTarget.getBoundingClientRect();
                    open(e.currentTarget.ownerDocument.body, left, bottom);
                },
            }, '⋯')
        );
    });
    return h('div', {
        ref: paneRef, onScroll, role: 'list',
        style: { flex: 1, overflowY: 'auto', userSelect: 'none', WebkitUserSelect: 'none' },
    },
        h('div', { style: { paddingTop: first * MATERIAL_ROW_HEIGHT, paddingBottom: (results.length - end) * MATERIAL_ROW_HEIGHT } }, rows),
        menu && createPortal(h(ContextMenu, {
            c, dense: true, x: menu.x, y: menu.y, ariaLabel: menu.ariaLabel,
            items: menu.items, onClose: () => setMenu(null),
        }), menu.parent)
    );
}

export function renderLeftPanel(s: State) {
    const { c, notification } = s;
    return h('div', {
        style: { width: PANEL_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column',
                 borderRight: `1px solid ${c.border}`, backgroundColor: c.panel }
    },
        renderCatalogRow(s),
        renderSearchRow(s),
        renderCountRow(s),
        notification && h('div', {
            style: { padding: '4px 8px', fontSize: 11, borderBottom: `1px solid ${c.border}`,
                     color: notification.type === 'ok' ? '#2fa84f' : '#e6194b' }
        }, notification.msg),
        h(MaterialList, { s })
    );
}
