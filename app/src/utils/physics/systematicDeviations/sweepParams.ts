/**
 * Sweep parameter encoding:
 *   - 'globalDeltaN' | 'globalDeltaK' | 'globalThicknessScale' | 'globalThicknessOffset'
 *   - 'mat:<materialId>:dn'
 *   - 'mat:<materialId>:dk'
 *   - 'mat:<materialId>:dScale'
 *   - 'mat:<materialId>:dOffset'
 *
 * For the *Offset params the swept value is in the deviation's current offset
 * unit (globalThicknessOffsetUnit / perMaterial[id].dOffsetUnit) — the sweep
 * varies the magnitude, the unit is fixed by the setup.
 */

// The per-material fields a sweep can vary.
import type { Deviation } from './deviationSpec.js';
type MaterialField = 'dn' | 'dk' | 'dScale' | 'dOffset';
const MATERIAL_FIELDS = new Set<string>(['dn', 'dk', 'dScale', 'dOffset']);

/**
 * Split `mat:<materialId>:<field>` into its parts, or null if `param` is not a
 * per-material parameter. Material ids are source-qualified and contain a colon
 * of their own (`builtin:SiO2`), so the field is the last segment and the id is
 * everything before it.
 */
export function parseMaterialParam(param: unknown) {
    if (typeof param !== 'string' || !param.startsWith('mat:')) return null;
    const rest = param.slice('mat:'.length);
    const cut = rest.lastIndexOf(':');
    if (cut <= 0) return null;
    const field = rest.slice(cut + 1);
    if (!MATERIAL_FIELDS.has(field)) return null;
    return { id: rest.slice(0, cut), field: field as MaterialField };
}

export function applyParamValue<T extends Deviation>(dev: T, param: unknown, v: number): T {
    if (param === 'globalDeltaN') {
        dev.globalDeltaN = v;
    } else if (param === 'globalDeltaK') {
        dev.globalDeltaK = v;
    } else if (param === 'globalThicknessScale') {
        dev.globalThicknessScale = v;
    } else if (param === 'globalThicknessOffset') {
        dev.globalThicknessOffset = v;
    } else {
        const mat = parseMaterialParam(param);
        if (mat) {
            dev.perMaterial = dev.perMaterial || {};
            dev.perMaterial[mat.id] = dev.perMaterial[mat.id]
                || { dn: 0, dk: 0, dScale: 1, dOffset: 0, dOffsetUnit: 'nm' };
            dev.perMaterial[mat.id]![mat.field] = v;
        }
    }
    return dev;
}
