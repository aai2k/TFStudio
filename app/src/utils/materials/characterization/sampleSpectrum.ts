/**
 * How a calculated channel of a characterization differs from the measured one. The witness
 * itself is evaluated by the backend (crate tf-nk), which holds the optical model.
 */

/** Signed angular difference for Δ, wrapped into [-180°, 180°); the ordinary one for the rest. */
export function channelDifference(quantity: string, left: number, right: number) {
    if (quantity !== 'DEL') return left - right;
    return ((left - right + 540) % 360) - 180;
}
