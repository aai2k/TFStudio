import { resolveColor } from '../../../../utils/materials/catalogManager.js';
import { designMaterialLookup } from '../../../../utils/materials/designMaterials.js';

// The colour of each material the layers of a profile are made of, by material id.
export function buildMatColorMap(design: Parameters<typeof designMaterialLookup>[0], layers: { materialId?: string; material?: string }[]) {
    const resolveMaterial = designMaterialLookup(design);
    const map: Record<string, string> = {};
    for (const l of layers) {
        const key = l.materialId || l.material;
        if (key && !map[key]) {
            const mat = resolveMaterial(key);
            map[key] = mat ? resolveColor(mat) : '#555555';
        }
    }
    return map;
}
