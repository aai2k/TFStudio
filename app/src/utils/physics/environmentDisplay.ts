// The merit table and Environments window read these values from the backend.
type Part = { id: string; scored?: boolean; mf?: number | null };

/**
 * The values `count` rows show in environment `id`, out of the `environments` a display lists:
 * `{ computed, errors, bandLevels }`, a row not scored there having none. Null when the display
 * has no entry for that environment, one switched off or with no row to score.
 */
export function environmentRows<T extends { id: string; computed: unknown[]; errors: unknown[]; bandLevels: unknown[] }>(environments: T[] | null | undefined, id: string) {
    const entry = (environments || []).find(group => group.id === id);
    return entry ? { computed: entry.computed, errors: entry.errors, bandLevels: entry.bandLevels } : null;
}

/**
 * Each environment's part of MF², MF_k² / Σ MF_j² over the environments that count in the MF,
 * keyed by id: the environments a display lists that are scored. Empty when one of their merits
 * is unknown; every part 0 when the merit is 0.
 */
export function environmentParts(environments: Part[] | null | undefined): Map<string, number> {
    const counted = (environments || []).filter(group => group.scored);
    if (counted.some(group => group.mf == null)) return new Map();
    const total = counted.reduce((sum, group) => sum + group.mf! * group.mf!, 0);
    return new Map(counted.map(group => [group.id, total > 0 ? (group.mf! * group.mf!) / total : 0]));
}

/**
 * Each row's share of MF², added over the environments it is scored in: in environment k a row
 * holds the share the backend gave it of that environment's sum (`shares` of the environment),
 * scaled by the environment's part of MF² (environmentParts). Null for a row that adds to no
 * environment's sum, and for every row when an environment's merit is unknown.
 */
export function environmentContributions(operands: readonly object[], environments: (Part & { shares?: (number | null)[] | null })[] | null | undefined) {
    const shares: (number | null)[] = new Array(operands.length).fill(null);
    const parts = environmentParts(environments);
    if (parts.size === 0) return shares;
    for (const group of environments!.filter(entry => parts.has(entry.id))) {
        (group.shares || []).forEach((share, i) => {
            if (share != null) shares[i] = (shares[i] ?? 0) + share * parts.get(group.id)!;
        });
    }
    return shares;
}
