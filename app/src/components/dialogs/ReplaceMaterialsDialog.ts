/**
 * ReplaceMaterialsDialog — swap any material used in the design for another.
 *
 * Lists every distinct material referenced by the media, substrate and both
 * layer stacks, and by the design's other environments, with its usage count.
 * Applying a replacement changes every matching reference. Optionally
 * preserves each changed layer's n·d optical thickness at the design
 * reference wavelength.
 */

import { environmentMaterialIds } from '../../utils/environments/environments.js';
import { replaceEnvironmentMaterials } from '../../utils/environments/environmentMaterials.js';
import { resolveColor } from '../../utils/materials/catalogManager.js';
import { designMaterialName, resolveDesignMaterial } from '../../utils/materials/designMaterials.js';
import { MaterialPicker } from '../ui/MaterialPicker.js';
import { Checkbox } from '../ui/Checkbox.js';
import type { CSSProperties } from 'react';
import type { SavedDesign, SavedLayer } from '../../utils/io/newDesign.js';
import type { useAppSettings } from '../../hooks/useAppSettings.js';

declare const React: typeof import('react');
type Settings = ReturnType<typeof useAppSettings>;
const { createElement: h, useState, useMemo } = React;

/** Distinct material ids across the complete optical stack, in first-seen order. */
export function collectMaterials(design: SavedDesign) {
    const order: string[] = [];
    const counts = new Map<string, number>();
    const add = (id: string | null | undefined) => {
        if (!id) return;
        if (!counts.has(id)) { counts.set(id, 0); order.push(id); }
        counts.set(id, counts.get(id)! + 1);
    };

    add(design.incidentMedium);
    add(design.substrate?.material);
    add(design.exitMedium);
    for (const arr of [design.frontLayers || [], design.backLayers || []]) {
        for (const layer of arr) add(layer.material);
    }
    for (const id of environmentMaterialIds(design)) add(id);
    return order.map(id => ({ id, count: counts.get(id)! }));
}

/** Return a design with every reference in `replacements` changed atomically. */
export function replaceMaterialReferences(design: SavedDesign, replacements: Record<string, string>, options: { keepOpticalThickness?: boolean; referenceWavelength?: number } = {}) {
    const replace = (id: string | undefined) => replacements[id!] || id;
    const keepOpticalThickness = !!options.keepOpticalThickness;
    const lambda = Number(options.referenceWavelength || design.referenceWavelength || 550);
    const swapLayers = (layers: SavedLayer[]) => (layers || []).map(layer => {
        const material = replace(layer.material);
        if (material === layer.material) return layer;
        let thickness = layer.thickness;
        if (keepOpticalThickness && lambda > 0) {
            try {
                const oldResolved = resolveDesignMaterial(design, layer.material!);
                const newResolved = resolveDesignMaterial(design, material!);
                if (oldResolved.status !== 'missing' && newResolved.status !== 'missing') {
                    const oldN = oldResolved.material.getNK(lambda)?.[0];
                    const newN = newResolved.material.getNK(lambda)?.[0];
                    if (Number.isFinite(oldN) && Number.isFinite(newN) && oldN! > 0 && newN! > 0) {
                        thickness = layer.thickness! * oldN! / newN!;
                    }
                }
            } catch { /* Preserve physical thickness if either material cannot be sampled. */ }
        }
        return { ...layer, material, thickness };
    });
    return replaceEnvironmentMaterials({
        ...design,
        incidentMedium: replace(design.incidentMedium),
        substrate: { ...design.substrate, material: replace(design.substrate?.material) },
        exitMedium: replace(design.exitMedium),
        frontLayers: swapLayers(design.frontLayers),
        backLayers: swapLayers(design.backLayers),
    } as SavedDesign & Parameters<typeof replaceEnvironmentMaterials>[0], replacements);
}

export function ReplaceMaterialsDialog({ design, updateDesign, c, t, onClose }: { design: SavedDesign; updateDesign: (design: SavedDesign) => void; c: Settings['c']; t: Settings['t']; onClose: () => void }) {
    const de = t.designEditor;
    const rm = de.replaceMaterials;
    const used = useMemo(() => collectMaterials(design), [design]);

    // Replacement map: original id → chosen id. Absent / equal ⇒ unchanged.
    const [repl, setRepl] = useState<Record<string, string>>({});
    const [keepOpticalThickness, setKeepOpticalThickness] = useState(false);

    const changed = used.filter(m => repl[m.id] && repl[m.id] !== m.id);

    const apply = () => {
        if (changed.length === 0) { onClose(); return; }
        const map = Object.fromEntries(changed.map(m => [m.id, repl[m.id]!]));
        updateDesign(replaceMaterialReferences(design, map, {
            keepOpticalThickness,
            referenceWavelength: design.referenceWavelength || 550,
        }));
        onClose();
    };

    const overlay: CSSProperties = {
        position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
    };
    const panel: CSSProperties = {
        backgroundColor: c.panel, borderRadius: 8, padding: 24,
        width: 460, maxWidth: '92vw', maxHeight: '85vh', overflow: 'auto',
        boxShadow: '0 10px 40px rgba(0,0,0,0.3)', border: `1px solid ${c.border}`,
    };
    const btn = (primary: boolean): CSSProperties => ({
        padding: '7px 16px', fontSize: 12, cursor: 'pointer', borderRadius: 6,
        border: `1px solid ${primary ? c.accent : c.border}`,
        backgroundColor: primary ? c.accent : 'transparent',
        color: primary ? '#fff' : c.text,
        opacity: (primary && changed.length === 0) ? 0.5 : 1,
    });

    const nameOf = (id: string) => designMaterialName(design, id);
    const colorOf = (id: string) => {
        const resolved = resolveDesignMaterial(design, id);
        return resolved.status === 'missing' ? c.error : resolveColor(resolved.material);
    };

    return h('div', { style: overlay },
        h('div', { style: panel },
            h('h2', { style: { marginTop: 0, marginBottom: 6, fontSize: 17, fontWeight: 'bold', color: c.text } },
                rm.title),
            h('p', { style: { marginTop: 0, marginBottom: 16, fontSize: 12, color: c.textDim, lineHeight: 1.4 } },
                rm.desc),

            used.length === 0
                ? h('div', { style: { padding: '18px 4px', fontSize: 13, color: c.textDim, textAlign: 'center' } },
                    rm.none)
                : h('div', null,
                    // Column headers
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6,
                        fontSize: 10, fontWeight: 600, color: c.textDim, textTransform: 'uppercase', letterSpacing: 0.5 } },
                        h('span', { style: { flex: 1 } }, rm.from),
                        h('span', { style: { width: 18, textAlign: 'center' } }, '→'),
                        h('span', { style: { flex: 1 } }, rm.to)),
                    used.map(m => h('div', { key: m.id,
                        style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 } },
                        // Current material (static)
                        h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
                            height: 22, padding: '0 4px', border: `1px solid ${c.border}`, borderRadius: 3,
                            backgroundColor: c.bg } },
                            h('span', { style: { width: 9, height: 9, borderRadius: '50%', flexShrink: 0,
                                backgroundColor: colorOf(m.id) } }),
                            h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap', fontSize: 12, color: c.text } }, nameOf(m.id)),
                            h('span', { style: { fontSize: 10, color: c.textDim, flexShrink: 0 },
                                title: rm.usageTip }, rm.usage(m.count))),
                        h('span', { style: { width: 18, textAlign: 'center', color: c.textDim, flexShrink: 0 } }, '→'),
                        // Replacement picker (same control the layer rows use)
                        h('div', { style: { flex: 1, minWidth: 0 } },
                            h(MaterialPicker, {
                                value: repl[m.id] || m.id, c, t,
                                onChange: (newId) => setRepl(prev => ({ ...prev, [m.id]: newId })),
                            })))),
                ),

            h('label', {
                title: rm.keepOpticalThicknessTip,
                style: {
                    display: 'flex', alignItems: 'center', gap: 7, marginTop: 14,
                    color: c.text, cursor: 'pointer', fontSize: 12,
                },
            },
                h(Checkbox, {
                    c, checked: keepOpticalThickness,
                    onChange: event => setKeepOpticalThickness(event.target.checked),
                }),
                rm.keepOpticalThickness,
                h('span', { style: { color: c.textDim } },
                    rm.atReference(design.referenceWavelength || 550)),
            ),

            h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 } },
                h('button', { onClick: onClose, style: btn(false) }, rm.cancel),
                h('button', { onClick: apply, disabled: changed.length === 0, style: btn(true) },
                    changed.length ? rm.applyN(changed.length) : rm.apply))
        )
    );
}
