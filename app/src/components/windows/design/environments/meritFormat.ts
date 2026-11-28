// How the Environments window writes a merit and a row's share of it, as the Merit Function
// Editor's table does (meritFunctionEditor/mfTable/operandViewModel.js of the JavaScript app).

export const DASH = '—';

// A row's share of the weighted sum of squares the merit function is the root of. It is a share
// of MF², not of MF, because the terms are additive there and the square root is not linear.
export function fmtContribution(fraction: number | null | undefined) {
    if (fraction == null) return '—';
    if (fraction === 0) return '0';
    if (fraction < 0.001) return '<0.1%';
    return (fraction * 100).toFixed(1) + '%';
}
