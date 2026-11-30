/** 'back' for a design coated on the back alone, 'front' otherwise. */
export const depositedSide = (design: { surfaceMode?: string | null } | null | undefined): 'front' | 'back' =>
    design?.surfaceMode === 'back_only' ? 'back' : 'front';

/**
 * Put the selected coating in the front stack, where the worksheet engine
 * starts at the last layer. Reversing the stored back stack puts its
 * substrate-adjacent layer last.
 */
export function depositedAsFront<Layer, Design extends { surfaceMode?: string | null }>(
    design: (Design & { backLayers?: readonly Layer[] | null }) | null | undefined,
    side = depositedSide(design),
) {
    return !design || side === 'front' ? design : { ...design, frontLayers: [...(design.backLayers || [])].reverse() };
}
