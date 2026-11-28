/** Components stored in a dielectric dispersion fit. */
export type FitComponent =
    | { kind: 'zero'; coefficients: number[] }
    | { kind: 'urbach' | 'cauchy'; coefficients: number[] }
    | { kind: 'sellmeier'; coefficients: number[]; terms: number };

export function sellmeierValue(parameters: number[], wavelengthMicrometers: number, terms: number, rangeSquared: number[] | null): number {
    const wavelengthSquared = wavelengthMicrometers * wavelengthMicrometers;
    let nSquared = parameters[0]!;
    for (let term = 0; term < terms; term++) {
        const strength = parameters[1 + 2 * term]!;
        const pole = parameters[2 + 2 * term]!;
        if (rangeSquared && pole > rangeSquared[0]! && pole < rangeSquared[1]!) return NaN;
        nSquared += strength * wavelengthSquared / (wavelengthSquared - pole);
    }
    return nSquared > 0 ? Math.sqrt(nSquared) : NaN;
}

export function evaluateFitComponent(component: FitComponent, wavelengthNm: number): number {
    const wavelength = wavelengthNm / 1000;
    if (component.kind === 'zero') return 0;
    if (component.kind === 'urbach') {
        const [amplitude, inverseTerm, linearTerm] = component.coefficients;
        return amplitude! * Math.exp(inverseTerm! / wavelength + linearTerm! * wavelength);
    }
    if (component.kind === 'cauchy') {
        return component.coefficients.reduce(
            (sum, coefficient, order) => sum + coefficient * wavelength ** (-2 * order), 0);
    }
    if (component.kind === 'sellmeier') {
        return sellmeierValue(component.coefficients, wavelength, component.terms, null);
    }
    return NaN;
}
