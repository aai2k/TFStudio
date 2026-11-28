// The design as the backend takes it for a run that may build layers from a pool of materials:
// the definitions of the pool's materials travel with the design's own.

import { embedDesignMaterials } from '../materials/designMaterials.js';

/**
 * `design` with a `materials` block that holds the definition of every non-built-in material
 * it references and of every material of `pool` (entries `{ id, ... }`), the form a design file
 * is written in.
 */
export function designWithPool<T extends NonNullable<Parameters<typeof embedDesignMaterials>[0]>>(design: T, pool: { id: string }[]) {
    const own = embedDesignMaterials(design);
    const carrier = {
        ...design,
        backLayers: [...(design.backLayers || []), ...pool.map(entry => ({ material: entry.id }))],
    };
    const { materials } = embedDesignMaterials(carrier);
    return materials ? { ...own, materials } : own;
}
