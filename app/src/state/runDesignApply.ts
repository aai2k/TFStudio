import type { SavedDesign } from '../utils/io/newDesign.js';

export type DesignState = { activeDesignId: string | null; designs: Record<string, SavedDesign> };
export type RunDesignStart = { id: string | null; matches: (design: SavedDesign) => boolean };

export function designAtRun({ activeDesignId: id, designs }: DesignState): RunDesignStart {
    const stored = id ? designs[id] : undefined;
    return { id, matches: design => design === stored };
}

/** A full design reply is one normal edit. The project file keeps its own id and name. */
export function decideDesignApply(start: RunDesignStart, current: DesignState & { isOptimizing: boolean }, design: SavedDesign) {
    if (!start.id) return { reason: 'noDesign' } as const;
    if (current.activeDesignId !== start.id) return { reason: 'switched' } as const;
    if (current.isOptimizing) return { reason: 'optimizing' } as const;
    const stored = Object.hasOwn(current.designs, start.id) ? current.designs[start.id] : undefined;
    if (!stored || !start.matches(stored)) return { reason: 'edited' } as const;
    const patch: Partial<SavedDesign> = { ...design };
    delete patch.id;
    delete patch.name;
    for (const key of Object.keys(stored)) {
        if (key !== 'id' && key !== 'name' && !Object.hasOwn(patch, key)) patch[key] = undefined;
    }
    return { id: start.id, stored, patch };
}
