//! Dispersion formulas: n of a material from its coefficients, in three number
//! ranges that never meet.
//!
//! - 1 to 13: the Zemax AGF formulas (Zemax OpticStudio glass catalog format).
//! - 101 to 106: the general Sellmeier and Cauchy series, which take any number of
//!   terms, and the OptiLayer family. 104 to 106 use the classical forms; no
//!   OptiLayer file is routed to them.
//! - 201 to 209: the refractiveindex.info database's formulas 1 to 9, as defined
//!   in the database's `doc/Dispersion formulas.pdf`; database formula N is
//!   200 + N here. The database formula 7, Herzberger, is Zemax formula 3.
//!
//! The wavelength is always in micrometres. A coefficient list may be shorter than
//! the formula: a missing coefficient reads as 0, as a catalog pads unused terms.
//! Nothing is clamped. Where n would not be real and positive (past a pole, where
//! n squared is negative, where a form that gives n directly reaches 0 or below)
//! the material has no index and the result is `None`, rather than a stand-in
//! value that would give a plausible spectrum for a layer that is not there.

/// The offset of the refractiveindex.info range: database formula N is formula
/// `RII_FORMULA_OFFSET + N`.
pub const RII_FORMULA_OFFSET: i64 = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Formula {
    /// 1: n² = a0 + a1 λ² + a2 λ⁻² + a3 λ⁻⁴ + a4 λ⁻⁶ + a5 λ⁻⁸
    Schott,
    /// 2: n² - 1 = Σ Kᵢ λ² / (λ² - Lᵢ), three terms, Lᵢ in µm²
    Sellmeier1,
    /// 3 and 207: n = A + B L + C L² + D λ² + E λ⁴ + F λ⁶ with L = 1 / (λ² - 0.028)
    Herzberger,
    /// 4: n² - 1 = A + B1 λ² / (λ² - λ1²) + B2 / (λ² - λ2²)
    Sellmeier2,
    /// 5: n = n0 + A / λ + B / λ^3.5
    Conrady,
    /// 6: Sellmeier with four terms
    Sellmeier3,
    /// 7: n² = A + B / (λ² - C) - D λ²
    HandbookOfOptics1,
    /// 8: n² = A + B λ² / (λ² - C) - D λ²
    HandbookOfOptics2,
    /// 9: n² = A + B λ² / (λ² - C) + D λ² / (λ² - E)
    Sellmeier4,
    /// 10: n² = a0 + a1 λ² + a2 λ⁻² + a3 λ⁻⁴ + a4 λ⁻⁶ + a5 λ⁻⁸ + a6 λ⁻¹⁰ + a7 λ⁻¹²
    Extended,
    /// 11: Sellmeier with five terms
    Sellmeier5,
    /// 12: n² = a0 + a1 λ² + a2 λ⁻² + a3 λ⁻⁴ + a4 λ⁻⁶ + a5 λ⁻⁸ + a6 λ⁴ + a7 λ⁶
    Extended2,
    /// 13: n² = a0 + a1 λ² + a2 λ⁴ + a3 λ⁻² + a4 λ⁻⁴ + a5 λ⁻⁶ + a6 λ⁻⁸ + a7 λ⁻¹⁰ + a8 λ⁻¹²
    Extended3,
    /// 101: n² = A0 + Σ Bᵢ λ² / (λ² - Cᵢ), any number of (B, C) pairs, Cᵢ in µm²
    GeneralSellmeier,
    /// 102: n = A0 + A1 λ⁻² + A2 λ⁻⁴ + ..., any number of terms
    CauchySeries,
    /// 103: n² = A0 + A1 λ² + A2 λ⁻² + A3 λ⁻⁴ + A4 λ⁻⁶ + A5 λ⁻⁸ + A6 λ⁴
    OptiLayerSchott,
    /// 104: n = A0 + A1 / (A2 - λ), Hartmann, Astrophys. J. 8, 218 (1898)
    Hartmann,
    /// 105: n = A0 + A1 / (A2 - λ)^1.2
    Hartmann2,
    /// 106: n² = A0 - A1 λ², the real part of the Drude form without damping
    Drude,
    /// 201: n² - 1 = C1 + Σ Cᵢ λ² / (λ² - Cᵢ₊₁²), resonances as wavelengths in µm
    RiiSellmeier,
    /// 202: n² - 1 = C1 + Σ Cᵢ λ² / (λ² - Cᵢ₊₁), resonances in µm²
    RiiSellmeier2,
    /// 203: n² = C1 + Σ Cᵢ λ^Cᵢ₊₁
    RiiPolynomial,
    /// 204: n² = C1 + C2 λ^C3 / (λ² - C4^C5) + C6 λ^C7 / (λ² - C8^C9) + Σ Cᵢ λ^Cᵢ₊₁ from C10
    RiiFormula4,
    /// 205: n = C1 + Σ Cᵢ λ^Cᵢ₊₁
    RiiCauchy,
    /// 206: n - 1 = C1 + Σ Cᵢ / (Cᵢ₊₁ - λ⁻²), Cᵢ₊₁ in µm⁻²
    RiiGases,
    /// 208: (n² - 1) / (n² + 2) = C1 + C2 λ² / (λ² - C3) + C4 λ², C3 in µm². The left
    /// side is the Lorentz-Lorenz form (Macleod, Thin-Film Optical Filters, 5th
    /// ed., Eq. 15.9, "Composite Material Models", with εr = n²).
    RiiRetro,
    /// 209: n² = C1 + C2 / (λ² - C3) + C4 (λ - C5) / ((λ - C5)² + C6), C3 and C6 in µm², C5 in µm
    RiiExotic,
}

impl Formula {
    /// The formula with this number, or `None` for a number nothing evaluates.
    pub fn from_number(number: i64) -> Option<Formula> {
        use Formula::*;
        Some(match number {
            1 => Schott,
            2 => Sellmeier1,
            3 | 207 => Herzberger,
            4 => Sellmeier2,
            5 => Conrady,
            6 => Sellmeier3,
            7 => HandbookOfOptics1,
            8 => HandbookOfOptics2,
            9 => Sellmeier4,
            10 => Extended,
            11 => Sellmeier5,
            12 => Extended2,
            13 => Extended3,
            101 => GeneralSellmeier,
            102 => CauchySeries,
            103 => OptiLayerSchott,
            104 => Hartmann,
            105 => Hartmann2,
            106 => Drude,
            201 => RiiSellmeier,
            202 => RiiSellmeier2,
            203 => RiiPolynomial,
            204 => RiiFormula4,
            205 => RiiCauchy,
            206 => RiiGases,
            208 => RiiRetro,
            209 => RiiExotic,
            _ => return None,
        })
    }

    /// The real refractive index at `lambda_um`, or `None` where the formula
    /// gives no real, positive n. A coefficient that is NaN gives no index.
    pub fn index(self, coefficients: &[f64], lambda_um: f64) -> Option<f64> {
        let c = coefficients;
        let l = lambda_um;
        use Formula::*;
        let n = match self {
            Schott => schott(c, l).sqrt(),
            Sellmeier1 => sellmeier1(c, l).sqrt(),
            Herzberger => herzberger(c, l),
            Sellmeier2 => sellmeier2(c, l).sqrt(),
            Conrady => at(c, 0) + at(c, 1) / l + at(c, 2) / l.powf(3.5),
            Sellmeier3 => sellmeier3(c, l).sqrt(),
            HandbookOfOptics1 => {
                let l2 = l * l;
                (at(c, 0) + pole_term(at(c, 1), l2 - at(c, 2)) - at(c, 3) * l2).sqrt()
            }
            HandbookOfOptics2 => {
                let l2 = l * l;
                (at(c, 0) + resonance_term(at(c, 1), l2, at(c, 2)) - at(c, 3) * l2).sqrt()
            }
            Sellmeier4 => {
                let l2 = l * l;
                (at(c, 0)
                    + resonance_term(at(c, 1), l2, at(c, 2))
                    + resonance_term(at(c, 3), l2, at(c, 4)))
                .sqrt()
            }
            Extended => extended(c, l).sqrt(),
            Sellmeier5 => sellmeier5(c, l).sqrt(),
            Extended2 => extended2(c, l).sqrt(),
            Extended3 => extended3(c, l).sqrt(),
            GeneralSellmeier => {
                let l2 = l * l;
                let mut n2 = at(c, 0);
                let mut i = 1;
                while i + 1 < c.len() {
                    n2 += resonance_term(c[i], l2, c[i + 1]);
                    i += 2;
                }
                n2.sqrt()
            }
            CauchySeries => {
                let inverse_squared = 1.0 / (l * l);
                let mut n = 0.0;
                let mut power = 1.0;
                for &a in c {
                    n += a * power;
                    power *= inverse_squared;
                }
                n
            }
            OptiLayerSchott => {
                let l2 = l * l;
                (at(c, 0)
                    + at(c, 1) * l2
                    + at(c, 2) / l2
                    + at(c, 3) / (l2 * l2)
                    + at(c, 4) / (l2 * l2 * l2)
                    + at(c, 5) / (l2 * l2 * l2 * l2)
                    + at(c, 6) * l2 * l2)
                    .sqrt()
            }
            Hartmann => at(c, 0) + pole_term(at(c, 1), at(c, 2) - l),
            Hartmann2 => at(c, 0) + pole_term(at(c, 1), (at(c, 2) - l).powf(1.2)),
            Drude => (at(c, 0) - at(c, 1) * l * l).sqrt(),
            RiiSellmeier => {
                let l2 = l * l;
                rii_series(c, 1, 1.0 + at(c, 0), |b, r| b * l2 / (l2 - r * r)).sqrt()
            }
            RiiSellmeier2 => {
                let l2 = l * l;
                rii_series(c, 1, 1.0 + at(c, 0), |b, r| b * l2 / (l2 - r)).sqrt()
            }
            RiiPolynomial => rii_series(c, 1, at(c, 0), |a, e| a * l.powf(e)).sqrt(),
            RiiFormula4 => rii_formula_4(c, l),
            RiiCauchy => rii_series(c, 1, at(c, 0), |a, e| a * l.powf(e)),
            RiiGases => {
                let sigma2 = 1.0 / (l * l);
                rii_series(c, 1, 1.0 + at(c, 0), |b, s| b / (s - sigma2))
            }
            RiiRetro => {
                let l2 = l * l;
                let r = at(c, 0) + at(c, 1) * l2 / (l2 - at(c, 2)) + at(c, 3) * l2;
                ((1.0 + 2.0 * r) / (1.0 - r)).sqrt()
            }
            RiiExotic => {
                let d = l - at(c, 4);
                (at(c, 0) + at(c, 1) / (l * l - at(c, 2)) + at(c, 3) * d / (d * d + at(c, 5)))
                    .sqrt()
            }
        };
        (n.is_finite() && n > 0.0).then_some(n)
    }
}

/// Coefficient `i`, 0 where the list stops short of it.
fn at(coefficients: &[f64], i: usize) -> f64 {
    coefficients.get(i).copied().unwrap_or(0.0)
}

/// a / d. A term whose multiplier a is 0 adds nothing, rather than 0/0 at its own
/// pole: a catalog pads unused coefficient pairs with zeros.
fn pole_term(a: f64, d: f64) -> f64 {
    if a == 0.0 { 0.0 } else { a / d }
}

/// K λ² / (λ² - L), a resonance at L µm².
fn resonance_term(k: f64, l2: f64, pole: f64) -> f64 {
    pole_term(k * l2, l2 - pole)
}

fn schott(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    at(c, 0)
        + at(c, 1) * l2
        + at(c, 2) / l2
        + at(c, 3) / (l2 * l2)
        + at(c, 4) / (l2 * l2 * l2)
        + at(c, 5) / (l2 * l2 * l2 * l2)
}

fn sellmeier1(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    1.0 + resonance_term(at(c, 0), l2, at(c, 1))
        + resonance_term(at(c, 2), l2, at(c, 3))
        + resonance_term(at(c, 4), l2, at(c, 5))
}

fn herzberger(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    let big_l = 1.0 / (l2 - 0.028);
    at(c, 0)
        + at(c, 1) * big_l
        + at(c, 2) * big_l * big_l
        + at(c, 3) * l2
        + at(c, 4) * l2 * l2
        + at(c, 5) * l2 * l2 * l2
}

fn sellmeier2(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    let first_pole = at(c, 2) * at(c, 2);
    let second_pole = at(c, 4) * at(c, 4);
    1.0 + at(c, 0)
        + resonance_term(at(c, 1), l2, first_pole)
        + pole_term(at(c, 3), l2 - second_pole)
}

fn sellmeier3(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    1.0 + resonance_term(at(c, 0), l2, at(c, 1))
        + resonance_term(at(c, 2), l2, at(c, 3))
        + resonance_term(at(c, 4), l2, at(c, 5))
        + resonance_term(at(c, 6), l2, at(c, 7))
}

fn extended(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    at(c, 0)
        + at(c, 1) * l2
        + at(c, 2) / l2
        + at(c, 3) / (l2 * l2)
        + at(c, 4) / (l2 * l2 * l2)
        + at(c, 5) / (l2 * l2 * l2 * l2)
        + at(c, 6) / (l2 * l2 * l2 * l2 * l2)
        + at(c, 7) / (l2 * l2 * l2 * l2 * l2 * l2)
}

fn sellmeier5(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    1.0 + resonance_term(at(c, 0), l2, at(c, 1))
        + resonance_term(at(c, 2), l2, at(c, 3))
        + resonance_term(at(c, 4), l2, at(c, 5))
        + resonance_term(at(c, 6), l2, at(c, 7))
        + resonance_term(at(c, 8), l2, at(c, 9))
}

fn extended2(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    at(c, 0)
        + at(c, 1) * l2
        + at(c, 2) / l2
        + at(c, 3) / (l2 * l2)
        + at(c, 4) / (l2 * l2 * l2)
        + at(c, 5) / (l2 * l2 * l2 * l2)
        + at(c, 6) * l2 * l2
        + at(c, 7) * l2 * l2 * l2
}

fn extended3(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    at(c, 0)
        + at(c, 1) * l2
        + at(c, 2) * l2 * l2
        + at(c, 3) / l2
        + at(c, 4) / (l2 * l2)
        + at(c, 5) / (l2 * l2 * l2)
        + at(c, 6) / (l2 * l2 * l2 * l2)
        + at(c, 7) / (l2 * l2 * l2 * l2 * l2)
        + at(c, 8) / (l2 * l2 * l2 * l2 * l2 * l2)
}

/// `start` plus a term of two coefficients from `first` on, as far as the list
/// goes. A coefficient the list does not give reads as 0, as in the database's own
/// evaluator (`database/tools/nkexplorer.py`), so a series that stops after a
/// term's multiplier keeps that term with its partner at 0. A term whose multiplier
/// is 0 is left out.
fn rii_series(c: &[f64], first: usize, start: f64, term: impl Fn(f64, f64) -> f64) -> f64 {
    let mut sum = start;
    let mut i = first;
    while i < c.len() {
        if c[i] != 0.0 {
            sum += term(c[i], at(c, i + 1));
        }
        i += 2;
    }
    sum
}

/// C4^C5 and C8^C9 are taken as written, sign included: C4 = -0.006 with C5 = 1
/// puts λ² + 0.006 in the denominator.
fn rii_formula_4(c: &[f64], l: f64) -> f64 {
    let l2 = l * l;
    let resonance = |first: usize| {
        at(c, first) * l.powf(at(c, first + 1)) / (l2 - at(c, first + 2).powf(at(c, first + 3)))
    };
    let mut n2 = at(c, 0);
    if at(c, 1) != 0.0 {
        n2 += resonance(1);
    }
    if at(c, 5) != 0.0 {
        n2 += resonance(5);
    }
    rii_series(c, 9, n2, |a, e| a * l.powf(e)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// N-BK7 (SCHOTT) as Zemax Sellmeier 1, K1 L1 K2 L2 K3 L3.
    const BK7: [f64; 6] = [
        1.03961212,
        0.00600069867,
        0.231792344,
        0.0200179144,
        1.01046945,
        103.560653,
    ];

    #[test]
    fn bk7_sellmeier_gives_its_catalog_index() {
        // SCHOTT lists n_d = 1.5168 for N-BK7 at 587.5618 nm.
        let n = Formula::Sellmeier1.index(&BK7, 0.5875618).unwrap();
        assert!((n - 1.5168).abs() < 1e-4, "{n}");
    }

    #[test]
    fn a_number_with_no_formula_is_none() {
        for number in [-1, 0, 14, 100, 107, 200, 210] {
            assert_eq!(Formula::from_number(number), None, "{number}");
        }
    }

    #[test]
    fn database_formula_7_is_zemax_formula_3() {
        assert_eq!(Formula::from_number(207), Formula::from_number(3));
    }

    #[test]
    fn a_pole_gives_no_index() {
        // n² = 1 + 4 λ² / (λ² - 1): negative between 0 and the pole at 1 µm.
        assert_eq!(Formula::Sellmeier1.index(&[4.0, 1.0], 0.5), None);
        assert_eq!(Formula::Sellmeier1.index(&[4.0, 1.0], 1.0), None);
        assert!(Formula::Sellmeier1.index(&[4.0, 1.0], 2.0).is_some());
    }

    #[test]
    fn padded_zero_terms_add_nothing_at_their_own_pole() {
        // A pair (0, 0) is 0 / 0 at λ² = 0 if evaluated; it must read as no term.
        let padded = [0.6961663, 0.0046791, 0.0, 0.0, 0.0, 0.0];
        let alone = [0.6961663, 0.0046791];
        assert_eq!(
            Formula::Sellmeier1.index(&padded, 0.5),
            Formula::Sellmeier1.index(&alone, 0.5)
        );
        assert_eq!(Formula::Sellmeier1.index(&[0.0; 6], 0.0), Some(1.0));
    }

    #[test]
    fn a_missing_coefficient_reads_as_zero() {
        assert_eq!(Formula::CauchySeries.index(&[], 0.5), None);
        assert_eq!(Formula::RiiCauchy.index(&[1.5], 0.5), Some(1.5));
        assert_eq!(Formula::Schott.index(&[2.25], 0.5), Some(1.5));
    }

    #[test]
    fn general_sellmeier_ignores_an_unpaired_last_coefficient() {
        let paired = [1.0, 0.7, 0.005];
        let with_stray = [1.0, 0.7, 0.005, 0.4];
        assert_eq!(
            Formula::GeneralSellmeier.index(&paired, 0.6),
            Formula::GeneralSellmeier.index(&with_stray, 0.6)
        );
    }

    #[test]
    fn a_nan_coefficient_gives_no_index() {
        assert_eq!(
            Formula::RiiSellmeier.index(&[0.0, 1.0, f64::NAN], 0.5),
            None
        );
        assert_eq!(Formula::Schott.index(&[2.25, f64::NAN], 0.5), None);
    }

    #[test]
    fn retro_inverts_the_lorentz_lorenz_form() {
        // With only C1 = 0.2, (n² - 1) / (n² + 2) = 0.2 gives n² = (1 + 0.4) / 0.8.
        let n = Formula::RiiRetro.index(&[0.2], 0.5).unwrap();
        assert!((n * n - 1.75).abs() < 1e-15);
    }
}
