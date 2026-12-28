import type { PickerPalette } from './PickerDropdown.js';
import type en from '../../constants/locales/en.js';
import type { PickerItem } from './PickerDropdown.js';
declare const React: typeof import('react');
type Design = Parameters<typeof resolveDesignMaterial>[0];
type Props = { value: string; onChange: (id: string) => void; c: PickerPalette; t: typeof en; compact?: boolean; catalogsOnly?: boolean; autoOpen?: boolean; initialQuery?: string; onClose?: (reason: 'pick' | 'escape' | 'trigger' | 'outside' | null) => void; mark?: 'focus' | 'selected' | null; openOnDoubleClick?: boolean };
/**
 * MaterialPicker — custom material selector dropdown with catalog browser and search.
 *
 * Replaces the native <select> MaterialSelect. Supports both legacy builtin IDs
 * (e.g. 'BK7') and compound catalog IDs (e.g. 'schott:N-BK7'). The dropdown
 * shell (trigger, overlay, search, catalog tabs) is the shared PickerDropdown;
 * this module supplies the material-specific search, labels, and colours.
 */

import { getCatalogs, getMaterialById, searchMaterials, materialLabel, resolveColor } from '../../utils/materials/catalogManager.js';
import { DESIGN_CATALOG_ID } from '../../utils/materials/designCatalog.js';
import { conflictingIds, designMaterialIds, resolveDesignMaterial } from '../../utils/materials/designMaterials.js';
import { useCatalogRevision } from '../../utils/materials/useCatalogRevision.js';
import { DesignContext } from '../../state/DesignContext.js';
import { catalogLabel } from '../materials/catalogLabel.js';
import { PickerDropdown } from './PickerDropdown.js';

const { createElement: h, useContext } = React;

/**
 * The materials the active design already uses, listed under their own reference
 * ids so picking one writes the id the design resolves.
 *
 * They come first because a design's own materials are the likely choice for its
 * next layer, and because a material embedded in a travelling .tfs has no local
 * catalog to be found in. An id resolves the way the spectrum is computed: a
 * catalog here first, then the copy the design carries.
 */
export function designEntries(design: Design, query: string) {
    if (!design) return [];
    const q = (query || '').toLowerCase().trim();
    return designMaterialIds(design)
        .map(id => ({ id, ...resolveDesignMaterial(design, id) }))
        .filter(entry => entry.status !== 'missing')
        .filter(({ id, material }) => !q
            || id.toLowerCase().includes(q)
            || (material.name || '').toLowerCase().includes(q));
}

/**
 * Dot colour and name for the closed trigger.
 *
 * An id that resolves nowhere keeps its own name: showing Air would make a
 * broken design look repaired even though its stored reference is intact.
 */
function triggerAppearance(design: Design, id: string) {
    const resolved = design ? resolveDesignMaterial(design, id) : null;
    const material = resolved && resolved.status !== 'missing'
        ? resolved.material
        : getMaterialById(id);
    return {
        dotColor: material ? resolveColor(material) : '#888',
        label: material ? (material.name || materialLabel(id)) : materialLabel(id),
    };
}

function designRows(design: Design, query: string, designLabel: string) {
    return designEntries(design, query).map(({ id, material, status }) => ({
        id, matId: id, catalogId: DESIGN_CATALOG_ID, group: DESIGN_CATALOG_ID,
        label: material.name || id,
        color: resolveColor(material), family: material.group,
        badge: status === 'embedded' ? designLabel : null,
    }));
}

/**
 * The catalog rows matching `query`. A catalog material under an id the design
 * computes with a copy of its own from another catalog (see conflictingIds) is
 * left out: picking that id gives a layer the design's copy, not the material
 * the row shows.
 */
export function catalogRows(design: Design, query: string, groupId: string | null) {
    const foreign = conflictingIds(design);
    return searchMaterials(query, groupId)
        .map(({ catalogId, catalogName, material }) => ({
            id: `${catalogId}:${material.id}`,
            matId: material.id,
            catalogId,
            group: catalogId,
            label: material.name || material.id,
            color: resolveColor(material), family: material.group,
            badge: catalogId !== 'builtin' ? catalogName : null,
        }))
        .filter(row => !foreign.has(row.id));
}

/**
 * Whether a row carries the current value.
 *
 * A material the design already uses is listed twice, in the design group and in
 * the catalog it came from. The catalog row takes the mark, so the picker opens
 * on where the material actually comes from; the design group keeps it for a
 * definition the design computes with itself: one that travelled inside the
 * file and has no catalog here, or one from another catalog of the same id.
 */
export function rowIsCurrent(item: PickerItem, { value, resolvedId, inCatalog }: { value: string; resolvedId: string; inCatalog: boolean }) {
    const matches = resolvedId === item.id
        || (resolvedId === `builtin:${item.matId}` && item.catalogId === 'builtin')
        || (value === item.matId && item.catalogId === 'builtin');
    if (!matches) return false;
    return (item.group === DESIGN_CATALOG_ID) === !inCatalog;
}

/**
 * The catalog tab the picker opens on: the one holding the current material, or
 * the design group when the design computes with its own copy. `all` when the
 * id resolves nowhere, which leaves the list showing everything there is to pick.
 */
export function currentGroupOf(design: Design, resolvedId: string) {
    const { status } = resolveDesignMaterial(design, resolvedId);
    if (status === 'catalog') {
        return resolvedId.includes(':') ? resolvedId.slice(0, resolvedId.indexOf(':')) : 'builtin';
    }
    return status === 'embedded' ? DESIGN_CATALOG_ID : 'all';
}

/**
 * @param {object} props
 * @param {string} props.value current material ID (legacy or compound)
 * @param {(id: string) => void} props.onChange called with new compound material ID
 * @param {object} props.c color palette
 * @param {object} props.t locale
 * @param {boolean} [props.compact] true = narrow trigger (layer rows), false = full-width (media rows)
 * @param {boolean} [props.catalogsOnly] hide the open design's own materials, for
 *                   callers that build a stack outside it and resolve ids
 *                   against the catalogs alone
 * @param {boolean} [props.autoOpen] mount already open, for a table cell opened
 *                   from the keyboard, with `initialQuery` in the search box
 * @param {string} [props.initialQuery] initial search query
 * @param {function} [props.onClose] called with how the list closed; see PickerDropdown
 * @param {string} [props.mark] the table cell's selection, drawn on the trigger;
 *                   see PickerDropdown
 * @param {boolean} [props.openOnDoubleClick] in a table cell, a click selects the
 *                   cell and the list opens on a double-click or the chevron
 *
 * With no design open there are no design materials to list either: the
 * placeholder the provider hands out then is nobody's design.
 */
export function MaterialPicker({
    value, onChange, c, t, compact, catalogsOnly, autoOpen = false, initialQuery = '', onClose, mark, openOnDoubleClick,
}: Props) {
    const options = useMaterialPickerOptions(value, t, catalogsOnly);
    return h(PickerDropdown, { ...options, onChange, c, compact, autoOpen, initialQuery, onClose, mark, openOnDoubleClick });
}

export function useMaterialPickerOptions(value: string, t: typeof en, catalogsOnly = false) {
    const mp = t.materialPicker;
    // Read directly rather than through useDesign(): the picker is also mounted
    // by windows that do not sit under a design provider.
    const context = useContext(DesignContext);
    const noDesign = catalogsOnly || context?.hasActiveDesign === false;
    const design = noDesign ? null : (context?.design || null);
    // The trigger's colour, and its name for a catalog material, come from the
    // catalogs, which can change while the value stays the same.
    useCatalogRevision();

    const resolvedId = value || 'builtin:Air';
    const { dotColor, label } = triggerAppearance(design, resolvedId);
    const inCatalog = resolveDesignMaterial(design, resolvedId).status === 'catalog';
    // The incident medium already qualifies for the Design tab. Only a
    // partial design needs a search through the other material references.
    const hasDesignMaterials = !!design?.incidentMedium || designMaterialIds(design).length > 0;
    // Catalog filter tabs, resolved fresh so newly-scanned catalogs appear.
    const groups = [
        ...(hasDesignMaterials ? [{ id: DESIGN_CATALOG_ID, label: mp.designCatalog }] : []),
        ...getCatalogs().map(cat => ({ id: cat.id, label: catalogLabel(cat) })),
    ];

    const search = (query: string, groupId: string | null) => [
        ...(groupId && groupId !== DESIGN_CATALOG_ID
            ? [] : designRows(design, query, mp.designCatalog)),
        ...(groupId === DESIGN_CATALOG_ID ? [] : catalogRows(design, query, groupId)),
    ];

    return {
        value: resolvedId,
        triggerLabel: label, triggerColor: dotColor,
        groups, search, sections: true,
        currentGroup: currentGroupOf(design, resolvedId),
        isActive: (item: PickerItem) => rowIsCurrent(item, { value, resolvedId, inCatalog }),
        searchPlaceholder: mp.searchPlaceholder,
        allLabel: mp.allCatalogs,
        emptyText: t.materialEditor.noMaterials,
    };
}
