import { quantizeLayers, withSideLayers } from './layerTools.js';
type Design = Parameters<typeof withSideLayers>[0];

/** Layer numbers are one-based in the order shown in the Design Editor. */
export function layerRangeText(rows: readonly { id: string }[], ids: ReadonlySet<string>) {
    const groups: string[] = [];
    for (let i = 0; i < rows.length; i++) {
        if (!ids.has(rows[i]!.id)) continue;
        const first = i + 1;
        while (i + 1 < rows.length && ids.has(rows[i + 1]!.id)) i++;
        groups.push(first === i + 1 ? String(first) : first + '-' + (i + 1));
    }
    return groups.join(', ');
}

export function parseLayerRange(text: string, rows: readonly { id: string }[]) {
    const ids = new Set<string>();
    for (const part of text.split(/[,，]/)) {
        const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part);
        if (!match) return null;
        const first = Number(match[1]), last = Number(match[2] ?? match[1]);
        if (first < 1 || last < first || last > rows.length) return null;
        for (let i = first; i <= last; i++) ids.add(rows[i - 1]!.id);
    }
    return ids;
}

export type SelectionEdit = 'multiply' | 'offset' | 'set' | 'round';

const thicknessAfter = {
    multiply: (d: number, value: number) => d * value,
    offset: (d: number, value: number) => d + value,
    set: (_d: number, value: number) => value,
};

function validValue(mode: SelectionEdit, value: number) {
    if (!Number.isFinite(value)) return false;
    if (mode === 'round') return value > 0;
    return mode === 'offset' || value >= 0;
}

export function editSelectedThicknesses(design: Design, side: string, ids: ReadonlySet<string>, mode: SelectionEdit, value: number) {
    if (!validValue(mode, value)) return null;
    const layers = design[side === 'back' ? 'backLayers' : 'frontLayers'] || [];
    const selected = layers.filter(layer => ids.has(layer.id) && !layer.locked);
    const changed = mode === 'round'
        ? quantizeLayers(selected, design, { mode: 'step', value })
        : selected.map(layer => ({ ...layer, thickness: thicknessAfter[mode](layer.thickness, value) }));
    if (changed.some(layer => !Number.isFinite(layer.thickness) || layer.thickness < 0)) return null;
    const byId = new Map(changed.filter((layer, index) => layer.thickness !== selected[index]!.thickness)
        .map(layer => [layer.id, layer]));
    return byId.size ? withSideLayers(design, side, layers.map(layer => byId.get(layer.id) ?? layer)) : null;
}
