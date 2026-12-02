import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { resolveDesignMaterial } from '../../../../utils/materials/designMaterials.js';
import type { LineSeriesOption } from 'echarts';

// The colour of each material the layers of a profile are made of, by material id.
export function buildMatColorMap(design: Parameters<typeof resolveDesignMaterial>[0], layers: { materialId?: string; material?: string }[]) {
    const map: Record<string, string> = {};
    for (const l of layers) {
        const key = l.materialId || l.material;
        if (key && !map[key]) {
            const resolved = resolveDesignMaterial(design, key);
            map[key] = resolved.status === 'missing' ? '#555555' : resolveColor(resolved.material);
        }
    }
    return map;
}

/** Shade each film between consecutive boundaries on the field's depth axis. */
export function fieldLayerBands(bounds: number[], colors: (string | undefined)[]): LineSeriesOption['markArea'] {
    return {
        silent: true,
        data: colors.slice(0, Math.max(0, bounds.length - 1)).map((color, index) => [
            { xAxis: bounds[index]!, itemStyle: { color: color || '#555555', opacity: 0.13 } },
            { xAxis: bounds[index + 1]! },
        ]),
    };
}
