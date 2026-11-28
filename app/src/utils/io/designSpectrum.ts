type Series = { theta: number } & Record<string, number | number[]>;
type Spectrum = { lambda?: number[]; series?: Series[] } | null | undefined;

/**
 * CSV column builder for a design's spectrum (export).
 *
 * Computes the active design's T/R/A spectrum over a λ grid + AOI list (honoring
 * the surface evaluation mode) and turns it into named columns for tableToCsv.
 * computeDesignSpectrum computes the preview of the design import dialog, on the
 * same TMM entry points as Optical Evaluation but without a cone of incidence.
 * The Measured Spectra window's "Export design spectrum" panel names its columns
 * with designSpectrumColumns.
 *
 * computeDesignSpectrum is impure (resolves materials from the catalog); the
 * column builder designSpectrumColumns is pure and unit-tested.
 */

function formatTheta(t: number) {
    return Number.isInteger(t) ? String(t) : t.toFixed(1);
}

// Per-polarization series key for each quantity. A (absorptance) has no separate
// s/p series in the evaluator output, so it is emitted for 'avg' only.
const POL_KEY: Record<string, Record<string, string>> = {
    avg: { T: 'T',  R: 'R',  A: 'A' },
    s:   { T: 'Ts', R: 'Rs' },
    p:   { T: 'Tp', R: 'Rp' },
};

/**
 * Build CSV columns from a computed spectrum.
 * @param spec  { lambda, series }
 * @param opts  quantities (subset of ['T','R','A'], default all),
 *              pols (subset of ['avg','s','p'], default ['avg']),
 *              asPercent (default true → 0..100, else fraction)
 * @returns { x: lambda, columns: [{ name, values }] }
 */
export function designSpectrumColumns(spec: Spectrum, opts: { quantities?: string[]; pols?: string[]; asPercent?: boolean } = {}) {
    const { lambda = [], series = [] } = spec || {};
    const quantities = opts.quantities || ['T', 'R', 'A'];
    const pols = opts.pols || ['avg'];
    const asPercent = opts.asPercent !== false;
    const multiAoi = series.length > 1;

    const columns: { name: string; values: number[] }[] = [];
    series.forEach(s => {
        const suffix = multiAoi ? ` @${formatTheta(s.theta)}°` : '';
        pols.forEach(pol => {
            quantities.forEach(q => {
                const key = POL_KEY[pol]?.[q];
                if (!key || !s[key]) return;                  // e.g. A has no s/p
                const polLabel = pol === 'avg' ? '' : ` ${pol}`;
                const name = `${q}${polLabel}${asPercent ? ' %' : ''}${suffix}`;
                columns.push({
                    name,
                    values: asPercent ? (s[key] as number[]).map(v => v * 100) : (s[key] as number[]).slice(),
                });
            });
        });
    });
    return { x: lambda, columns };
}
