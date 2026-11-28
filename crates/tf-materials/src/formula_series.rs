//! The dispersion formulas of `formula.rs` in series arithmetic: n and its first
//! three derivatives with respect to wavelength, from the same coefficients.
//!
//! Each evaluator uses the terms of the corresponding dispersion formula in the
//! same order so the series' value matches the formula's to a few
//! ulp (a test holds them to it). The wavelength is in micrometres, as for
//! [`Formula::index`]; where the formula gives no real, positive n there is no
//! series, and the material has no derivatives at that wavelength either.

use crate::formula::Formula;
use crate::series::Series;

/// Coefficient `i`, 0 where the list stops short of it.
fn at(coefficients: &[f64], i: usize) -> f64 {
    coefficients.get(i).copied().unwrap_or(0.0)
}

fn constant(value: f64) -> Series {
    Series::constant(value)
}

/// `0 + terms...`, left to right.
fn sum(terms: impl IntoIterator<Item = Series>) -> Series {
    terms
        .into_iter()
        .fold(constant(0.0), |total, term| total + term)
}

/// `strength / denominator`, nothing when the strength is 0: a catalog pads unused
/// terms with zeros, and a zero term at its own pole is 0/0.
fn pole_term(strength: f64, denominator: Series) -> Series {
    if strength == 0.0 {
        constant(0.0)
    } else {
        constant(strength).div(denominator)
    }
}

/// `K lambda^2 / (lambda^2 - L)`, a resonance at `L` um^2, nothing when K is 0.
fn resonance_term(strength: f64, l2: Series, pole: f64) -> Series {
    if strength == 0.0 {
        return constant(0.0);
    }
    l2.scale(strength).div(l2 - constant(pole))
}

/// `base + sum_i K_i lambda^2 / (lambda^2 - L_i)` over `pairs` pairs of `c`.
fn resonance_sum(c: &[f64], l2: Series, pairs: usize) -> Series {
    let mut result = constant(1.0);
    for pair in 0..pairs {
        result = result + resonance_term(at(c, 2 * pair), l2, at(c, 2 * pair + 1));
    }
    result
}

/// `lambda^2` and `lambda^-2, lambda^-4, ...` up to `lambda^(-2 maximum)`;
/// index 0 of the powers is unused.
fn inverse_even_powers(lambda: Series, maximum: usize) -> (Series, Vec<Series>) {
    let l2 = lambda.square();
    let mut powers = vec![constant(0.0), constant(1.0).div(l2)];
    for power in 2..=maximum {
        powers.push(powers[power - 1] * powers[1]);
    }
    (l2, powers)
}

fn herzberger(c: &[f64], lambda: Series) -> Option<Series> {
    let l2 = lambda.square();
    let term = constant(1.0).div(l2 - constant(0.028));
    sum([
        constant(at(c, 0)),
        term.scale(at(c, 1)),
        term.square().scale(at(c, 2)),
        l2.scale(at(c, 3)),
        l2.square().scale(at(c, 4)),
        (l2.square() * l2).scale(at(c, 5)),
    ])
    .into_index()
}

/// A term of two coefficients from `first` on, as far as the list goes; a
/// coefficient the list does not give reads as 0 and a term whose multiplier is 0
/// is left out, as the database's own evaluator has it.
fn rii_series(c: &[f64], first: usize, start: Series, term: impl Fn(f64, f64) -> Series) -> Series {
    let mut result = start;
    let mut i = first;
    while i < c.len() {
        if c[i] != 0.0 {
            result = result + term(c[i], at(c, i + 1));
        }
        i += 2;
    }
    result
}

/// `multiplier lambda^exponent`.
fn power_term(lambda: Series) -> impl Fn(f64, f64) -> Series {
    move |multiplier, exponent| lambda.powf(exponent).scale(multiplier)
}

/// C4^C5 and C8^C9 taken as written, as `formula.rs` has them.
fn rii_resonance(c: &[f64], lambda: Series, first: usize) -> Series {
    let l2 = lambda.square();
    let pole = at(c, first + 2).powf(at(c, first + 3));
    lambda
        .powf(at(c, first + 1))
        .scale(c[first])
        .div(l2 - constant(pole))
}

impl Formula {
    /// n at `lambda_um` and its first three derivatives, as the Taylor series
    /// `[n, n', n''/2, n'''/6]` in the wavelength in micrometres. `None` where the
    /// formula gives no real, positive n there.
    pub fn index_series(self, coefficients: &[f64], lambda_um: f64) -> Option<[f64; 4]> {
        let c = coefficients;
        let lambda = Series::variable(lambda_um);
        let l2 = lambda.square();
        use Formula::*;
        let series = match self {
            Schott => {
                let (l2, p) = inverse_even_powers(lambda, 4);
                sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)),
                    p[1].scale(at(c, 2)),
                    p[2].scale(at(c, 3)),
                    p[3].scale(at(c, 4)),
                    p[4].scale(at(c, 5)),
                ])
                .sqrt()
                .into_index()
            }
            Sellmeier1 => resonance_sum(c, l2, 3).sqrt().into_index(),
            Herzberger => herzberger(c, lambda),
            Sellmeier2 => {
                let second_pole = at(c, 4) * at(c, 4);
                sum([
                    constant(1.0 + at(c, 0)),
                    resonance_term(at(c, 1), l2, at(c, 2) * at(c, 2)),
                    pole_term(at(c, 3), l2 - constant(second_pole)),
                ])
                .sqrt()
                .into_index()
            }
            Conrady => sum([
                constant(at(c, 0)),
                constant(1.0).div(lambda).scale(at(c, 1)),
                lambda.powf(-3.5).scale(at(c, 2)),
            ])
            .into_index(),
            Sellmeier3 => resonance_sum(c, l2, 4).sqrt().into_index(),
            HandbookOfOptics1 => sum([
                constant(at(c, 0)),
                pole_term(at(c, 1), l2 - constant(at(c, 2))),
                l2.scale(-at(c, 3)),
            ])
            .sqrt()
            .into_index(),
            HandbookOfOptics2 => sum([
                constant(at(c, 0)),
                resonance_term(at(c, 1), l2, at(c, 2)),
                l2.scale(-at(c, 3)),
            ])
            .sqrt()
            .into_index(),
            Sellmeier4 => sum([
                constant(at(c, 0)),
                resonance_term(at(c, 1), l2, at(c, 2)),
                resonance_term(at(c, 3), l2, at(c, 4)),
            ])
            .sqrt()
            .into_index(),
            Extended => {
                let (l2, p) = inverse_even_powers(lambda, 6);
                sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)),
                    p[1].scale(at(c, 2)),
                    p[2].scale(at(c, 3)),
                    p[3].scale(at(c, 4)),
                    p[4].scale(at(c, 5)),
                    p[5].scale(at(c, 6)),
                    p[6].scale(at(c, 7)),
                ])
                .sqrt()
                .into_index()
            }
            Sellmeier5 => resonance_sum(c, l2, 5).sqrt().into_index(),
            Extended2 => {
                let (l2, p) = inverse_even_powers(lambda, 4);
                let l4 = l2.square();
                sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)),
                    p[1].scale(at(c, 2)),
                    p[2].scale(at(c, 3)),
                    p[3].scale(at(c, 4)),
                    p[4].scale(at(c, 5)),
                    l4.scale(at(c, 6)),
                    (l4 * l2).scale(at(c, 7)),
                ])
                .sqrt()
                .into_index()
            }
            Extended3 => {
                let (l2, p) = inverse_even_powers(lambda, 6);
                sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)),
                    l2.square().scale(at(c, 2)),
                    p[1].scale(at(c, 3)),
                    p[2].scale(at(c, 4)),
                    p[3].scale(at(c, 5)),
                    p[4].scale(at(c, 6)),
                    p[5].scale(at(c, 7)),
                    p[6].scale(at(c, 8)),
                ])
                .sqrt()
                .into_index()
            }
            GeneralSellmeier => {
                let mut n2 = constant(at(c, 0));
                let mut i = 1;
                while i + 1 < c.len() {
                    n2 = n2 + resonance_term(c[i], l2, c[i + 1]);
                    i += 2;
                }
                n2.sqrt().into_index()
            }
            CauchySeries => {
                let terms = c.len().max(1);
                let (_, p) = inverse_even_powers(lambda, (terms - 1).max(1));
                sum(std::iter::once(constant(at(c, 0)))
                    .chain((0..terms - 1).map(|offset| p[offset + 1].scale(at(c, offset + 1)))))
                .into_index()
            }
            OptiLayerSchott => {
                let (l2, p) = inverse_even_powers(lambda, 4);
                sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)),
                    p[1].scale(at(c, 2)),
                    p[2].scale(at(c, 3)),
                    p[3].scale(at(c, 4)),
                    p[4].scale(at(c, 5)),
                    l2.square().scale(at(c, 6)),
                ])
                .sqrt()
                .into_index()
            }
            Hartmann => {
                (constant(at(c, 0)) + pole_term(at(c, 1), constant(at(c, 2)) - lambda)).into_index()
            }
            Hartmann2 => {
                let strength = at(c, 1);
                let distance = constant(at(c, 2)) - lambda;
                let tail = if strength == 0.0 {
                    constant(0.0)
                } else {
                    distance.powf(-1.2).scale(strength)
                };
                (constant(at(c, 0)) + tail).into_index()
            }
            Drude => (constant(at(c, 0)) - l2.scale(at(c, 1)))
                .sqrt()
                .into_index(),
            RiiSellmeier => rii_series(c, 1, constant(1.0 + at(c, 0)), |strength, resonance| {
                l2.scale(strength).div(l2 - constant(resonance * resonance))
            })
            .sqrt()
            .into_index(),
            RiiSellmeier2 => rii_series(c, 1, constant(1.0 + at(c, 0)), |strength, resonance| {
                l2.scale(strength).div(l2 - constant(resonance))
            })
            .sqrt()
            .into_index(),
            RiiPolynomial => rii_series(c, 1, constant(at(c, 0)), power_term(lambda))
                .sqrt()
                .into_index(),
            RiiFormula4 => {
                let mut n2 = constant(at(c, 0));
                for first in [1, 5] {
                    if at(c, first) != 0.0 {
                        n2 = n2 + rii_resonance(c, lambda, first);
                    }
                }
                rii_series(c, 9, n2, power_term(lambda)).sqrt().into_index()
            }
            RiiCauchy => rii_series(c, 1, constant(at(c, 0)), power_term(lambda)).into_index(),
            RiiGases => {
                let inverse_squared = constant(1.0).div(l2);
                rii_series(c, 1, constant(1.0 + at(c, 0)), |strength, resonance| {
                    constant(strength).div(constant(resonance) - inverse_squared)
                })
                .into_index()
            }
            RiiRetro => {
                let polarizability = sum([
                    constant(at(c, 0)),
                    l2.scale(at(c, 1)).div(l2 - constant(at(c, 2))),
                    l2.scale(at(c, 3)),
                ]);
                (constant(1.0) + polarizability.scale(2.0))
                    .div(constant(1.0) - polarizability)
                    .sqrt()
                    .into_index()
            }
            RiiExotic => {
                let offset = lambda - constant(at(c, 4));
                sum([
                    constant(at(c, 0)),
                    constant(at(c, 1)).div(l2 - constant(at(c, 2))),
                    offset
                        .scale(at(c, 3))
                        .div(offset.square() + constant(at(c, 5))),
                ])
                .sqrt()
                .into_index()
            }
        };
        series.map(|s| s.0)
    }
}
