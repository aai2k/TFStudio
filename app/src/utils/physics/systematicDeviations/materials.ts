/**
 * Material enumeration and combined (global + per-material) perturbation
 * lookups used to turn a deviation spec into concrete Δn/Δk/scale/offset
 * numbers for a given material id.
 */

import { offsetToPhysicalNm } from './deviationSpec.js';
import type { Deviation } from './deviationSpec.js';
type Design = { frontLayers?: readonly { material?: string | null }[] | null; backLayers?: readonly { material?: string | null }[] | null; substrate?: { material?: string | null } | null; incidentMedium?: string | null; exitMedium?: string | null };
type Role = 'front' | 'back' | 'substrate' | 'incident' | 'exit';

/**
 * Enumerate unique materials referenced in the design: front, back and media.
 * Returns [{ id, roles }] in stable insertion order (front first, then back,
 * then substrate/incident/exit). `roles` lists every part the material plays.
 */
export function enumerateUniqueMaterials(design: Design | null | undefined) {
    if (!design) return [];
    // One entry per unique material id (deviations are keyed by material id, so a
    // single perturbation governs every place that material appears). We still
    // collect ALL roles it plays so the UI can show e.g. "Air (incident, exit)".
    const order: string[] = [];
    const roles = new Map<string, Role[]>();   // id → ['incident', 'exit', …] (insertion order, deduped)
    const add = (id: string | null | undefined, role: Role) => {
        if (!id) return;
        if (!roles.has(id)) { roles.set(id, []); order.push(id); }
        const r = roles.get(id)!;
        if (!r.includes(role)) r.push(role);
    };
    for (const l of (design.frontLayers || [])) add(l.material, 'front');
    for (const l of (design.backLayers  || [])) add(l.material, 'back');
    add(design.substrate?.material, 'substrate');
    add(design.incidentMedium, 'incident');
    add(design.exitMedium, 'exit');
    return order.map(id => ({ id, roles: roles.get(id)! }));
}

// ── Effective (combined) per-material perturbation ───────────────────────────

/** Combined Δn, Δk and thickness scale for a coating layer of material `matId`. */
export function effectiveForMaterial(dev: Deviation | null | undefined, matId: string | null | undefined) {
    const pm = (dev?.perMaterial && matId && dev.perMaterial[matId]) || null;
    return {
        dn:     (dev?.globalDeltaN || 0)            + (pm?.dn || 0),
        dk:     (dev?.globalDeltaK || 0)            + (pm?.dk || 0),
        dScale: (dev?.globalThicknessScale ?? 1)    * (pm?.dScale ?? 1),
    };
}

/**
 * Δn and Δk for a medium (incident, substrate or exit) of material `matId`.
 * The global shift models a deposition process running off nominal, which
 * cannot change the air or the substrate glass, so only a per-material entry
 * set on that material reaches a medium.
 */
export function effectiveForMedium(dev: Deviation | null | undefined, matId: string | null | undefined) {
    const pm = (dev?.perMaterial && matId && dev.perMaterial[matId]) || null;
    return { dn: pm?.dn || 0, dk: pm?.dk || 0 };
}

/**
 * Combined physical thickness offset (nm) for a layer of material `matId`.
 * Global and per-material offsets are converted to physical nm (using the
 * layer material's n at λ₀ for optical units) and summed.
 *
 * @param {object} dev
 * @param {string} matId
 * @param {number} nAtRef   the layer material's n(λ₀) — only used for ot/qw/fw
 * @param {number} lamRef   reference wavelength λ₀ in nm
 */
export function effectiveOffsetNm(dev: Deviation | null | undefined, matId: string | null | undefined, nAtRef: number, lamRef: number) {
    const pm = (dev?.perMaterial && matId && dev.perMaterial[matId]) || null;
    const g = offsetToPhysicalNm(dev?.globalThicknessOffset || 0,
                                 dev?.globalThicknessOffsetUnit || 'nm', nAtRef, lamRef);
    const m = offsetToPhysicalNm(pm?.dOffset || 0, pm?.dOffsetUnit || 'nm', nAtRef, lamRef);
    return g + m;
}
