//! How many cavities the specification needs, and the (m, k) prototypes that have the width it
//! asks for.

use crate::prototype::{above, coupling_order};
use std::f64::consts::PI;

/// The strongest and weakest a mirror may be, and the highest spacer order: the range the integer
/// search moves in and the prototype table offers, since a row outside it would be clamped the
/// moment the search began.
pub const MIRROR_MIN: i64 = 1;
pub const MIRROR_MAX: i64 = 41;
pub const ORDER_MIN: i64 = 1;
pub const ORDER_MAX: i64 = 400;

/// A fitted constant relating the specified passband width to the width the prototype table aims
/// at: 0.98 reproduces 31 of the 31 rows on record for the build it was fitted on, 1.00 does not.
pub const WIDTH_CONSTANT: f64 = 0.98;

/// What the Chebyshev estimate says about the number of cavities.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cavities {
    /// The smallest order for which the Chebyshev polynomial exceeds the threshold.
    pub q: usize,
    /// The recommendation: `q + 1`.
    pub recommended: usize,
    pub threshold: f64,
}

/// The Chebyshev estimate of the cavities a shape factor needs: the smallest `q` whose Chebyshev
/// polynomial `T_q(S)` exceeds `sqrt((1/Ts - 1) / rho)`, `rho = 1/Tp - 1` (Tikhonravov and
/// Trubetskov, Appl. Opt. 41, 3176 (2002), section 3 and Appendix A, Eq. 5, 6, 9 and A2),
/// recommending `q + 1`. A shape factor of 1.714 gives 5; 3 gives 3, recommending 4.
pub fn recommend_cavities(shape_factor: f64, t_pass: f64, t_stop: f64) -> Cavities {
    let s = shape_factor;
    if !above(s, 1.0) || !s.is_finite() {
        return Cavities {
            q: 0,
            recommended: 1,
            threshold: 0.0,
        };
    }
    let rho = 1.0 / t_pass - 1.0;
    let threshold = ((1.0 / t_stop - 1.0) / rho).sqrt();
    let (mut previous, mut current) = (1.0, s);
    if current > threshold {
        return Cavities {
            q: 1,
            recommended: 2,
            threshold,
        };
    }
    let mut q = 2;
    while q <= 60 {
        let next = 2.0 * s * current - previous;
        if next > threshold {
            break;
        }
        previous = current;
        current = next;
        q += 1;
    }
    Cavities {
        q,
        recommended: q + 1,
        threshold,
    }
}

/// The ratio of a Chebyshev filter's half-power width to its width at the specified passband
/// level: the x with `T_q(x) = sqrt(1/rho)` (Tikhonravov and Trubetskov 2002, Eq. 5 and 6).
fn half_power_width_ratio(q: usize, pass_level: f64) -> f64 {
    let rho = (1.0 / pass_level - 1.0).max(1e-12);
    ((1.0_f64 / rho).sqrt().acosh() / (q.max(1) as f64)).cosh()
}

/// One row of the prototype table: the outer mirror's layer count and the spacer order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FamilyRow {
    pub mirror: i64,
    pub spacer_order: i64,
}

/// The smallest spacer order whose (m, k) prototype is no wider than `rel_width`, a fraction of
/// lambda0: Thelen's passband edge, Macleod, Thin-Film Optical Filters, 5th ed., Eq. 8.59 to 8.61
/// (pp. 293-294), `dl/l0 = (4 / (k pi)) (nL/nH)^x (nH - nL) / (nH - nL + nL/k)`, `x = m + delta`,
/// inverted for k.
fn smallest_order(m: i64, rel_width: f64, n_h: f64, n_l: f64, delta: i64) -> i64 {
    let contrast = n_h - n_l;
    let numerator = (4.0 / PI) * (n_l / n_h).powf((m + delta) as f64) * contrast;
    (((numerator / rel_width - n_l) / contrast).ceil() as i64).max(1)
}

/// What the table is built from.
#[derive(Clone, Copy, Debug)]
pub struct FamilyRequest {
    pub n_h: f64,
    pub n_l: f64,
    pub n_substrate: f64,
    pub lambda0_nm: f64,
    pub cavities: f64,
    /// Specified passband full width, nm.
    pub target_fwhm_nm: f64,
    /// Transmittance the half-width is quoted at, 0 to 1.
    pub pass_level: f64,
    pub width_constant: f64,
    pub max_mirror: i64,
    pub max_order: i64,
}

impl FamilyRequest {
    pub fn new(
        n_h: f64,
        n_l: f64,
        n_substrate: f64,
        lambda0_nm: f64,
        cavities: f64,
        target_fwhm_nm: f64,
        pass_level: f64,
    ) -> Self {
        FamilyRequest {
            n_h,
            n_l,
            n_substrate,
            lambda0_nm,
            cavities,
            target_fwhm_nm,
            pass_level,
            width_constant: WIDTH_CONSTANT,
            max_mirror: MIRROR_MAX,
            max_order: ORDER_MAX,
        }
    }
}

/// The (m, k) pairs whose coupled q-cavity prototype all have about the passband width the
/// specification asks for, strongest mirror first. Rows run from m = 1 to the first m that reaches
/// the width at k = 1, in each the smallest order that fits, and rows beyond the range the integer
/// search holds are left out.
pub fn build_prototype_family(r: &FamilyRequest) -> Vec<FamilyRow> {
    if !(r.n_h > r.n_l && r.n_l > 0.0 && r.lambda0_nm > 0.0 && r.target_fwhm_nm > 0.0) {
        return Vec::new();
    }
    let delta = coupling_order(r.n_h, r.n_l, r.n_substrate);
    let q = (crate::prototype::js_round(r.cavities).max(1.0)) as usize;
    let rel_width = r.width_constant * half_power_width_ratio(q, r.pass_level) * r.target_fwhm_nm
        / r.lambda0_nm;
    let mut rows = Vec::new();
    for m in 1..=r.max_mirror {
        let k = smallest_order(m, rel_width, r.n_h, r.n_l, delta);
        if k <= r.max_order {
            rows.push(FamilyRow {
                mirror: m,
                spacer_order: k,
            });
        }
        if k == 1 {
            break;
        }
    }
    rows.reverse();
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_chebyshev_estimate_matches_the_papers_worked_examples() {
        // Tikhonravov and Trubetskov 2002: S = 1.714 needs five cavities; S = 3 needs 3, recommending 4.
        assert_eq!(recommend_cavities(1.714, 0.8913, 0.001).q, 5);
        let three = recommend_cavities(3.0, 0.8913, 0.001);
        assert_eq!((three.q, three.recommended), (3, 4));
        assert_eq!(recommend_cavities(1.0, 0.8913, 0.001).recommended, 1);
    }

    #[test]
    fn the_table_trades_stronger_mirrors_for_lower_spacer_orders() {
        let rows = build_prototype_family(&FamilyRequest::new(
            2.35, 1.46, 1.52, 600.0, 4.0, 3.0, 0.8913,
        ));
        assert!(!rows.is_empty());
        assert!(
            rows.windows(2)
                .all(|w| w[0].mirror > w[1].mirror && w[0].spacer_order <= w[1].spacer_order)
        );
        assert!(rows.iter().all(|r| (1..=400).contains(&r.spacer_order)));
    }
}
