/** Sampling used by the material editor's read-only chart and table. */
type SampledMaterial = { lambdaMin?: number; lambdaMax?: number; getNK: (wavelengthNm: number) => number[] };

export function computeReadOnlyCurves(selectedMat: SampledMaterial) {
    const lmin = Math.max(1, (selectedMat.lambdaMin || 0.3) * 1000);
    const lmax = Math.max(lmin + 1, (selectedMat.lambdaMax || 2.5) * 1000);
    const step = Math.max(1e-3, (lmax - lmin) / 300);
    const lambdas: number[] = [];
    for (let l = lmin; l <= lmax; l += step) lambdas.push(l);
    const ns: (number | null)[] = [], ks: (number | null)[] = [];
    for (const lam of lambdas) {
        try { const [n, k] = selectedMat.getNK(lam); ns.push(isFinite(n!) ? n! : null); ks.push(isFinite(k!) && k! > 1e-10 ? k! : null); }
        catch (_) { ns.push(null); ks.push(null); }
    }
    return { lambdas, ns, ks, hasK: ks.some(k => k != null && k > 0) };
}

export function sampleReadOnlyTable(lambdas: number[], selectedMat: SampledMaterial) {
    const stride = Math.max(1, Math.ceil(lambdas.length / 80));
    const tbl: number[][] = [];
    for (let i = 0; i < lambdas.length; i += stride) {
        const lam = lambdas[i]!;
        try { const [n, k] = selectedMat.getNK(lam); if (isFinite(n!)) tbl.push([lam, n!, k || 0]); } catch (_) { /* skip */ }
    }
    return tbl;
}
