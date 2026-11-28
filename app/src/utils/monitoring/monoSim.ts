/**
 * The plan of a monitored run: which witness chip each deposition step goes on. The worksheet
 * and the wavelength search are the backend's (`monitorWorksheet` and `autoChipLambdas`).
 */

/** Storage indices of `frontLayers` in the order they are deposited. */
export function depositionOrder(frontLayers: readonly unknown[] | null | undefined): number[] {
    const order = [];
    for (let i = (frontLayers || []).length - 1; i >= 0; i--) order.push(i);
    return order;
}

/** Chip number (1-based) for every deposition step, `perChip` layers per chip. */
export function assignChips(stepCount: number, perChip: number): number[] {
    const size = Math.max(1, Math.floor(perChip) || 1);
    return Array.from({ length: Math.max(0, stepCount) },
        (_, step) => Math.floor(step / size) + 1);
}

/**
 * The chips of a run in the order they first enter it, each with the deposition steps
 * (0-based) assigned to it. Layers carrying the same chip number are on the same physical
 * piece even when they are not deposited one after another.
 */
export function chipsInRunOrder(chipByStep: readonly number[]) {
    const byChip = new Map<number, number[]>();
    chipByStep.forEach((chip, step) => {
        const steps = byChip.get(chip);
        if (steps) steps.push(step);
        else byChip.set(chip, [step]);
    });
    return [...byChip].map(([chip, steps]) => ({ chip, steps }));
}
