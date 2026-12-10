import { PickerDropdown, type PickerItem } from '../../components/ui/PickerDropdown.js';
import { useMaterialPickerOptions } from '../../components/ui/MaterialPicker.js';
import { DESIGN_CATALOG_ID } from '../../utils/materials/designCatalog.js';
import type { Palette } from '../../constants/colorPalettes.js';
import type en from '../../constants/locales/en.js';

// Null follows the design substrate. Only real material IDs enter the design supplied to the optics engine.
export type SubstrateSelection = { id: string } | 'black' | null;
const idealId = '\0appearance:black';
const families = {
    'appearance:metals': 'Metal',
    'appearance:plastics': 'Plastic',
    'appearance:semiconductors': 'Semiconductor',
} as const;

function inFamily(row: PickerItem & { family?: unknown }, family: string) {
    if (row.group === DESIGN_CATALOG_ID && !row.badge) return false;
    if (row.family === family) return true;
    // The catalog groups the optical adhesive and encapsulant by their use as ambient media.
    return family === 'Plastic' && (row.id === 'builtin:EVA' || row.id === 'builtin:NOA61');
}

export function SubstrateMaterialPicker({ c, t, substrate, selection, onChange }: {
    c: Palette; t: typeof en; substrate: string; selection: SubstrateSelection; onChange: (value: SubstrateSelection) => void;
}) {
    const w = t.coatingAppearance;
    const ideal = selection === 'black';
    const options = useMaterialPickerOptions(ideal ? substrate : selection?.id ?? substrate, t);
    const black = { id: idealId, group: 'builtin', label: w.black, color: '#151515' };
    const groups = [{ id: 'appearance:metals', label: w.metals }, { id: 'appearance:plastics', label: w.polymers },
        { id: 'appearance:semiconductors', label: w.semiconductors }, ...options.groups];
    function search(query: string, group: string | null) {
        if (group && Object.hasOwn(families, group)) {
            const family = families[group as keyof typeof families];
            return options.search(query, null).filter(row => inFamily(row, family));
        }
        const rows = options.search(query, group);
        const includeIdeal = (!group || group === 'builtin') && w.black.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
        return includeIdeal ? [black, ...rows] : rows;
    }
    return <PickerDropdown {...options} c={c} value={ideal ? idealId : options.value} buttonLabel={w.bodyMaterial}
        triggerLabel={ideal ? black.label : options.triggerLabel} triggerColor={ideal ? black.color : options.triggerColor}
        currentGroup={ideal ? 'builtin' : options.currentGroup} groups={groups} search={search}
        isActive={item => ideal ? item.id === idealId : options.isActive(item)}
        onChange={id => onChange(id === idealId ? 'black' : { id })}/>;
}
