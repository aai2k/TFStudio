/**
 * The notes a merit evaluation keeps beside its row values: each row's error, the band levels
 * and the hue rows' chromas. After evalCore/evalContext.js of the JavaScript app; the
 * evaluation itself runs in Rust and arrives with these notes in `receivedDisplay`.
 */

type Notes = { operandErrors?: (string | null)[]; operandBandLevels?: (number | null)[]; operandColorChromas?: (number | null)[]; operandShares?: (number | null)[] };
export function operandEvaluationErrors(computed: Notes | unknown[] | null | undefined) {
    return (computed as Notes | null | undefined)?.operandErrors || [];
}

/** Achieved band level per row, aligned with `computed`; null where not applicable. */
export function operandBandLevels(computed: Notes | unknown[] | null | undefined) {
    return (computed as Notes | null | undefined)?.operandBandLevels || [];
}

/**
 * The chroma, C*ab or C*uv, beside the hue each hue row of colour (hab, huv) read, aligned
 * with `computed`; null or absent for every other row.
 */
export function operandColorChromas(computed: Notes | unknown[] | null | undefined) {
    return (computed as Notes | null | undefined)?.operandColorChromas || [];
}

/**
 * Each row's share of the squared merit, as a fraction of 1, aligned with `computed`; null for
 * a row that adds nothing to it.
 */
export function operandShares(computed: Notes | unknown[] | null | undefined) {
    return (computed as Notes | null | undefined)?.operandShares || [];
}

/**
 * `values`, an array of row values such as one copied back from the backend, with the rows'
 * errors, band levels, hue rows' chromas and shares of the merit kept on it, so
 * operandEvaluationErrors, operandBandLevels, operandColorChromas and operandShares read them
 * from it.
 */
export function withRowNotes<T extends unknown[]>(values: T, errors: (string | null)[], bandLevels: (number | null)[], chromas: (number | null)[] = [], shares: (number | null)[] = []): T & Notes {
    Object.defineProperty(values, 'operandErrors', { value: errors });
    Object.defineProperty(values, 'operandBandLevels', { value: bandLevels });
    Object.defineProperty(values, 'operandColorChromas', { value: chromas });
    Object.defineProperty(values, 'operandShares', { value: shares });
    return values as T & Notes;
}
