/** Sampling used by the material editor's charts and tables. */
type SampledMaterial = { lambdaMin?: number; lambdaMax?: number; getNK: (wavelengthNm: number) => number[] };

// Adding a fractional step repeatedly can skip the last wavelength, e.g. 400–2500 nm in 8.4 nm steps.
export function wavelengthGrid(min: number, max: number, intervals: number) {
    return Array.from({ length: intervals + 1 }, (_, i) =>
        i === intervals ? max : min + (max - min) * (i / intervals));
}

export function computeReadOnlyCurves(selectedMat: SampledMaterial) {
    const lmin = (selectedMat.lambdaMin || 0.3) * 1000;
    const lmax = (selectedMat.lambdaMax || 2.5) * 1000;
    return sampleIndexCurve(selectedMat.getNK, lmin, lmax > lmin ? lmax : lmin + 1, 300);
}

export function sampleIndexCurve(getNK: SampledMaterial['getNK'], min: number, max: number, intervals: number) {
    const lambdas = wavelengthGrid(min, max, intervals);
    const ns: (number | null)[] = [], ks: (number | null)[] = [];
    for (const lam of lambdas) {
        try { const [n, k] = getNK(lam); ns.push(isFinite(n!) ? n! : null); ks.push(isFinite(k!) && k! > 1e-10 ? k! : null); }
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
