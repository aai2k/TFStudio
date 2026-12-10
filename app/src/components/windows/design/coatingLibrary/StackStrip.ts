import { entryDesign } from '../../../../utils/coatingLibrary/entryModel.js';
import type { makeCoatingEntry } from '../../../../utils/coatingLibrary/entryModel.js';
declare const React: typeof import('react');
type Entry = ReturnType<typeof makeCoatingEntry>;
type Layer = { material: string; thickness: number };
import { resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import { materialLabel, resolveColor } from '../../../../utils/materials/catalogManager.js';
import { useCatalogRevision } from '../../../../utils/materials/useCatalogRevision.js';

const { createElement: h, useMemo } = React;

/**
 * Display color of every material an entry uses, resolved the way the entry
 * is evaluated (a catalog here first, then the definitions the entry carries)
 * and colored the way the Design Editor colors materials.
 */
export function entryMaterialColors(entry: Entry) {
    const design = entryDesign(entry);
    const colors = new Map<string, string | null>();
    for (const id of [entry.substrate, ...(entry.layers as Layer[]).map(layer => layer.material)]) {
        if (colors.has(id)) continue;
        const { material, status } = resolveDesignMaterial(design, id);
        colors.set(id, status === 'missing' ? null : resolveColor(material));
    }
    return colors;
}

/**
 * The stack as a strip of material-colored blocks, substrate side on the
 * left, each block's width following the square root of its thickness so a
 * thin layer next to a thick one stays visible.
 */
export function StackStrip({ entry, c, units, height = 6 }: { entry: Entry; c: { border: string; textDim: string; bg: string }; units: { nm: string }; height?: number }) {
    // Recoloured when a catalog holding one of the materials changes.
    const catalogRevision = useCatalogRevision();
    const colors = useMemo(() => entryMaterialColors(entry), [entry, catalogRevision]);
    return h('span', {
        style: {
            display: 'flex', height, width: '100%', borderRadius: 2, overflow: 'hidden',
            background: c.border,
        },
    }, (entry.layers as Layer[]).map((layer, i) => h('span', {
        key: i,
        title: `${i + 1}: ${materialLabel(layer.material)} ${layer.thickness.toFixed(1)} ${units.nm}`,
        style: {
            flex: `${Math.sqrt(Math.max(layer.thickness, 1))} 0 2px`,
            background: colors.get(layer.material) || c.textDim,
            borderRight: `1px solid ${c.bg}`,
        },
    })));
}
