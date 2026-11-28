/**
 * What the Stress window keeps in the renderer: the edit of the design's `stress` block and the
 * bar colours. The stress itself, per film and for the part, is computed by the backend
 * (`stressAnalysis`).
 */

import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';

/**
 * A design's `stress` block with `changes` applied, each a temperature in °C
 * or null to unset it, or undefined when nothing is left.
 *
 * Setting either temperature creates the block, and from then on the other
 * one reads as 20 °C rather than as absent. Clearing one drops it back out
 * again, and the last one out takes the block with it: a block holding
 * nothing is still a block, and would leave the design on a thermal run it
 * no longer describes, with no way back to stating no process at all.
 *
 * @param {Object|undefined} stress  the design's block, `{ temperatureC, depositionTemperatureC }`
 * @param {Object} changes           the fields to set, by the block's names
 */
export function stressBlockWith(stress: Record<string, unknown> | null | undefined, changes: Record<string, unknown>) {
    const next = { ...(stress || {}), ...changes };
    for (const field of Object.keys(next)) {
        if (next[field] == null) delete next[field];
    }
    return Object.keys(next).length ? next : undefined;
}

/** Bar colour per material of the rows, as Layer Thicknesses tints its bars. */
export function colorMapOf(design: Partial<SavedDesign> | null | undefined, rows: { materialId: string | null }[]) {
    const resolveMaterial = designMaterialLookup(design);
    const map: Record<string, string | null> = {};
    for (const row of rows) {
        if (!row.materialId || map[row.materialId]) continue;
        const material = resolveMaterial(row.materialId);
        map[row.materialId] = material ? resolveColor(material) : null;
    }
    return map;
}
