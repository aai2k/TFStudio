/**
 * The seed of a Monte Carlo run. Seeds are positive 32-bit integers: Mulberry32 maps 0 onto the
 * stream of 1, so 0 is left out and every seed names a stream of its own. The run itself, its
 * draws and its statistics, is the backend's.
 */

export const MAX_SEED = 0xFFFFFFFF;

/** A seed for a run that was not given one: uniform on 1 … 2³² − 1. */
export function randomSeed() {
    return 1 + Math.floor(Math.random() * MAX_SEED);
}

/** `seed` as a run uses it, or null when it is not a usable seed. */
export function normalizeSeed(seed: unknown) {
    const value = Math.floor(Number(seed));
    return value >= 1 && value <= MAX_SEED ? value : null;
}
