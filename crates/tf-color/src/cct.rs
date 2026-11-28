//! Correlated colour temperature and Duv: the Planckian radiator nearest a colour in CIE
//! 1960 u, v (CIE 15:2018 section 9.5; Y. Ohno, LEUKOS 10, 47 (2014)).

use crate::locus::planckian_xyz;
use crate::spaces::{Uv1960, Xy, uv_1960, xy_to_xyz};
use crate::tables::{Observer, PLANCK_C2, cmf_table, planck};
use std::sync::OnceLock;

/// The locus is searched from 1000 K to 10^6 K, on a grid of 1 mired (10^6 / T).
const MIRED_MIN: u32 = 1;
const MIRED_MAX: u32 = 1000;

/// Planckian chromaticities in CIE 1960 u, v at every whole mired of the range.
fn locus_grid(observer: Observer) -> &'static [Uv1960] {
    static TWO: OnceLock<Vec<Uv1960>> = OnceLock::new();
    static TEN: OnceLock<Vec<Uv1960>> = OnceLock::new();
    let cell = match observer {
        Observer::Two => &TWO,
        Observer::Ten => &TEN,
    };
    cell.get_or_init(|| {
        (MIRED_MIN..=MIRED_MAX)
            .map(|m| uv_1960(planckian_xyz(1e6 / f64::from(m), observer)))
            .collect()
    })
}

/// A function of temperature with its first and second derivative.
#[derive(Clone, Copy, Debug)]
struct Derivatives {
    f: f64,
    d1: f64,
    d2: f64,
}

/// `u` and `v` of the blackbody at `kelvin` in CIE 1960 u, v, each with its first and
/// second derivative in T: `u = 4X/D` and `v = 6Y/D`, `D = X + 15Y + 3Z`, with X, Y and Z
/// summed as [`planckian_xyz`] sums them. With `a = c2 / (lambda T)`, Planck's law gives
/// `dP/dT = P h / T`, `h = a e^a / (e^a - 1)`, and as `dh/dT = -(a/T) h'(a)`,
/// `h'(a) = e^a (e^a - 1 - a) / (e^a - 1)^2`, so `d2P/dT2 = P (h^2 - h - a h'(a)) / T^2`.
fn planckian_uv_derivatives(kelvin: f64, observer: Observer) -> (Derivatives, Derivatives) {
    let (mut x, mut y, mut z) = (0.0, 0.0, 0.0);
    let (mut dx, mut dy, mut dz) = (0.0, 0.0, 0.0);
    let (mut d2x, mut d2y, mut d2z) = (0.0, 0.0, 0.0);
    for &[lambda_nm, xb, yb, zb] in cmf_table(observer) {
        let a = PLANCK_C2 / (lambda_nm * kelvin);
        let e = a.exp();
        let p = planck(lambda_nm, kelvin);
        let h = a * e / (e - 1.0);
        let h_prime = e * (e - 1.0 - a) / ((e - 1.0) * (e - 1.0));
        let dp = p * h / kelvin;
        let d2p = p * (h * h - h - a * h_prime) / (kelvin * kelvin);
        x += p * xb;
        y += p * yb;
        z += p * zb;
        dx += dp * xb;
        dy += dp * yb;
        dz += dp * zb;
        d2x += d2p * xb;
        d2y += d2p * yb;
        d2z += d2p * zb;
    }
    let d = x + 15.0 * y + 3.0 * z;
    let dd = dx + 15.0 * dy + 3.0 * dz;
    let d2d = d2x + 15.0 * d2y + 3.0 * d2z;
    // f = kN/D: f' = k (N'D - ND') / D^2, f'' = k [(N''D - ND'') / D^2 - 2 D' (N'D - ND') / D^3].
    let ratio = |k: f64, n: f64, dn: f64, d2n: f64| Derivatives {
        f: k * n / d,
        d1: k * (dn * d - n * dd) / (d * d),
        d2: k * ((d2n * d - n * d2d) / (d * d) - 2.0 * dd * (dn * d - n * dd) / (d * d * d)),
    };
    (ratio(4.0, x, dx, d2x), ratio(6.0, y, dy, d2y))
}

/// The grid point nearest `sample`.
fn nearest_on_grid(grid: &[Uv1960], sample: Uv1960) -> usize {
    let mut best = 0;
    let mut best_distance = f64::INFINITY;
    for (i, point) in grid.iter().enumerate() {
        let d = (point.u - sample.u).powi(2) + (point.v - sample.v).powi(2);
        if d < best_distance {
            best_distance = d;
            best = i;
        }
    }
    best
}

/// `F(T) = (p(T) - s) . p'(T)`, half the slope in T of the squared distance from the
/// blackbody `p(T)` to the colour `s`, and its own slope.
fn distance_slope(sample: Uv1960, observer: Observer, kelvin: f64) -> (f64, f64) {
    let (u, v) = planckian_uv_derivatives(kelvin, observer);
    let (du, dv) = (u.f - sample.u, v.f - sample.v);
    (
        du * u.d1 + dv * v.d1,
        u.d1 * u.d1 + v.d1 * v.d1 + du * u.d2 + dv * v.d2,
    )
}

/// The T between `low` and `high` where `F(T) = 0`, by Newton's method on F, falling back
/// to bisection on a step that leaves the bracket.
fn nearest_temperature(sample: Uv1960, observer: Observer, mut low: f64, mut high: f64) -> f64 {
    let mut t = (low + high) / 2.0;
    for _ in 0..60 {
        let (f, ft) = distance_slope(sample, observer, t);
        if f > 0.0 {
            high = t;
        } else {
            low = t;
        }
        let step = if ft > 0.0 { f / ft } else { f64::NAN };
        if step.abs() <= 1e-13 * t || high - low <= 1e-13 * t {
            break;
        }
        let next = t - step;
        t = if next > low && next < high {
            next
        } else {
            (low + high) / 2.0
        };
    }
    t
}

/// The bracket around grid point `best`: the neighbouring mireds, or at an end of the grid
/// the one neighbour and the end itself (T falls as the mired rises). `None` where the
/// distance still falls past the end, so the nearest blackbody lies outside 1000 K to
/// 10^6 K.
fn bracket_around(
    best: usize,
    last: usize,
    sample: Uv1960,
    observer: Observer,
) -> Option<(f64, f64)> {
    let t_of = |i: usize| 1e6 / f64::from(MIRED_MIN + i as u32);
    if best == 0 && distance_slope(sample, observer, t_of(0)).0 < 0.0 {
        return None;
    }
    if best == last && distance_slope(sample, observer, t_of(last)).0 > 0.0 {
        return None;
    }
    Some((t_of((best + 1).min(last)), t_of(best.saturating_sub(1))))
}

/// Correlated colour temperature and Duv.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cct {
    /// The temperature in K of the Planckian radiator nearest the colour in CIE 1960 u, v;
    /// NaN where that radiator lies outside 1000 K to 10^6 K, and where `|Duv| > 0.05`,
    /// Ohno's limit of a meaningful CCT.
    pub cct_k: f64,
    /// The signed distance to that radiator, positive above the locus; NaN where there is
    /// none in range.
    pub duv: f64,
    /// The temperature of the nearest radiator whatever `Duv` is, in K.
    pub locus_k: f64,
}

/// The correlated colour temperature and Duv of a chromaticity: the nearest whole mired is
/// found on the grid, then the temperature between its neighbours. CIE 15:2004 defines
/// CCT on the 1931 2 degree observer.
pub fn correlated_color_temperature(xy: Xy, observer: Observer) -> Cct {
    let none = Cct {
        cct_k: f64::NAN,
        duv: f64::NAN,
        locus_k: f64::NAN,
    };
    if xy.y.is_nan() || xy.y <= 0.0 {
        return none;
    }
    let sample = uv_1960(xy_to_xyz(xy, 1.0));
    let grid = locus_grid(observer);
    let best = nearest_on_grid(grid, sample);
    let Some((low, high)) = bracket_around(best, grid.len() - 1, sample, observer) else {
        return none;
    };
    let t = nearest_temperature(sample, observer, low, high);
    let pl = uv_1960(planckian_xyz(t, observer));
    let sign = if sample.v > pl.v { 1.0 } else { -1.0 };
    let duv = sign * (pl.u - sample.u).hypot(pl.v - sample.v);
    Cct {
        cct_k: if duv.abs() > 0.05 { f64::NAN } else { t },
        duv,
        locus_k: t,
    }
}

/// The derivatives in x and y of the CCT and Duv of a chromaticity, each a pair
/// `[d/dx, d/dy]`, 0 where its value is NaN.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CctSlopes {
    pub value: Cct,
    pub d_cct: [f64; 2],
    pub d_duv: [f64; 2],
}

/// `[d/dx, d/dy]` of CIE 1960 u and v at the chromaticity: `u = 4x / q` and `v = 6y / q`, `q =
/// 12y - 2x + 3`.
fn uv_slopes(xy: Xy) -> ([f64; 2], [f64; 2]) {
    let q = 12.0 * xy.y - 2.0 * xy.x + 3.0;
    let q2 = q * q;
    (
        [(4.0 * q + 8.0 * xy.x) / q2, -48.0 * xy.x / q2],
        [12.0 * xy.y / q2, (6.0 * q - 72.0 * xy.y) / q2],
    )
}

/// What [`correlated_color_temperature`] gives at `xy`, with the derivatives in x and y of its
/// CCT and Duv. CCT is the T at which the blackbody `p(T)` is nearest the colour `s` in CIE 1960
/// u, v, so `F = (p - s) . p' = 0` there, and implicit differentiation gives `dT/ds = p' / F_T`,
/// `F_T = |p'|^2 + (p - s) . p''`. Duv is plus or minus `|s - p(T)|` at that T, and `s - p(T)`
/// lies along the normal to the locus there. As T is where the distance is least, its own motion
/// adds nothing, so `dDuv/ds` is that unit normal, turned towards +v; this holds on the locus
/// too, where `s - p(T)` has no direction of its own.
pub fn correlated_color_temperature_slopes(xy: Xy, observer: Observer) -> CctSlopes {
    let value = correlated_color_temperature(xy, observer);
    let none = CctSlopes {
        value,
        d_cct: [0.0; 2],
        d_duv: [0.0; 2],
    };
    if !value.duv.is_finite() {
        return none;
    }
    let sample = uv_1960(xy_to_xyz(xy, 1.0));
    let (u, v) = planckian_uv_derivatives(value.locus_k, observer);
    let (du, dv) = (sample.u - u.f, sample.v - v.f);
    let (d_sample_u, d_sample_v) = uv_slopes(xy);
    let f_t = u.d1 * u.d1 + v.d1 * v.d1 - du * u.d2 - dv * v.d2;
    let d_cct = if value.cct_k.is_finite() && f_t > 0.0 {
        std::array::from_fn(|j| (u.d1 * d_sample_u[j] + v.d1 * d_sample_v[j]) / f_t)
    } else {
        [0.0; 2]
    };
    let speed = u.d1.hypot(v.d1);
    let turn = if u.d1 >= 0.0 { 1.0 } else { -1.0 };
    let (nu, nv) = (-turn * v.d1 / speed, turn * u.d1 / speed);
    let d_duv = std::array::from_fn(|j| nu * d_sample_u[j] + nv * d_sample_v[j]);
    CctSlopes {
        value,
        d_cct,
        d_duv,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::spaces::chromaticity_xy;

    #[test]
    fn a_blackbody_has_its_own_temperature_and_no_duv() {
        for kelvin in [1500.0, 2856.0, 4000.0, 6500.0, 12000.0] {
            let xy = chromaticity_xy(planckian_xyz(kelvin, Observer::Two));
            let c = correlated_color_temperature(xy, Observer::Two);
            assert!(
                (c.cct_k - kelvin).abs() < 1e-3 * kelvin,
                "{kelvin}: {}",
                c.cct_k
            );
            assert!(c.duv.abs() < 1e-9, "{kelvin}: duv {}", c.duv);
        }
    }

    #[test]
    fn d65_is_6504_k_and_a_little_above_the_locus() {
        // CIE 15:2004: D65 has a CCT of 6504 K, and lies 0.003 above the Planckian locus.
        let c = correlated_color_temperature(
            Xy {
                x: 0.3127,
                y: 0.3290,
            },
            Observer::Two,
        );
        assert!((c.cct_k - 6504.0).abs() < 5.0, "{}", c.cct_k);
        assert!((c.duv - 0.0032).abs() < 5e-4, "{}", c.duv);
    }

    #[test]
    fn a_colour_far_from_the_locus_has_a_duv_and_no_cct() {
        // Saturated green: |Duv| far above 0.05.
        let c = correlated_color_temperature(Xy { x: 0.2, y: 0.7 }, Observer::Two);
        assert!(c.cct_k.is_nan());
        assert!(c.duv > 0.05);
        assert!(c.locus_k.is_finite());
    }

    #[test]
    fn a_colour_with_no_chromaticity_has_nothing() {
        let c = correlated_color_temperature(Xy { x: 0.0, y: 0.0 }, Observer::Two);
        assert!(c.cct_k.is_nan() && c.duv.is_nan() && c.locus_k.is_nan());
    }

    #[test]
    fn the_derivatives_of_the_blackbody_chromaticity_follow_differences() {
        let observer = Observer::Two;
        let (u, v) = planckian_uv_derivatives(5000.0, observer);
        let at = |t: f64| {
            let p = uv_1960(planckian_xyz(t, observer));
            (p.u, p.v)
        };
        let (uc, vc) = at(5000.0);
        assert!((u.f - uc).abs() < 1e-14 && (v.f - vc).abs() < 1e-14);
        // Central differences with steps of 2 K and 1 K, combined to cancel the h^2 term:
        // the remaining error is of order h^4.
        let first = |f: &dyn Fn(f64) -> f64, h: f64| (f(5000.0 + h) - f(5000.0 - h)) / (2.0 * h);
        let second = |f: &dyn Fn(f64) -> f64, h: f64| {
            (f(5000.0 + h) - 2.0 * f(5000.0) + f(5000.0 - h)) / (h * h)
        };
        let richardson = |d: &dyn Fn(f64) -> f64| (4.0 * d(1.0) - d(2.0)) / 3.0;
        let (fu, fv) = (|t: f64| at(t).0, |t: f64| at(t).1);
        let close = |got: f64, reference: f64, tolerance: f64| {
            assert!(
                (got - reference).abs() <= tolerance * reference.abs(),
                "{got:e} against {reference:e}"
            );
        };
        close(u.d1, richardson(&|h| first(&fu, h)), 1e-8);
        close(v.d1, richardson(&|h| first(&fv, h)), 1e-8);
        close(u.d2, richardson(&|h| second(&fu, h)), 1e-4);
        close(v.d2, richardson(&|h| second(&fv, h)), 1e-4);
    }

    #[test]
    fn the_slopes_of_cct_and_duv_are_their_derivatives() {
        let h = 1e-7;
        for xy in [
            Xy {
                x: 0.3457,
                y: 0.3585,
            },
            Xy {
                x: 0.3127,
                y: 0.3290,
            },
            Xy { x: 0.44, y: 0.40 },
        ] {
            let slopes = correlated_color_temperature_slopes(xy, Observer::Two);
            assert!(slopes.value.cct_k.is_finite());
            for axis in 0..2 {
                let at = |sign: f64| {
                    let mut p = xy;
                    if axis == 0 {
                        p.x += sign * h;
                    } else {
                        p.y += sign * h;
                    }
                    correlated_color_temperature(p, Observer::Two)
                };
                let (up, down) = (at(1.0), at(-1.0));
                let cct = (up.cct_k - down.cct_k) / (2.0 * h);
                let duv = (up.duv - down.duv) / (2.0 * h);
                assert!(
                    (slopes.d_cct[axis] - cct).abs() <= 1e-5 * cct.abs().max(1.0),
                    "{xy:?} axis {axis}: {} against {cct}",
                    slopes.d_cct[axis]
                );
                assert!(
                    (slopes.d_duv[axis] - duv).abs() <= 1e-5 * duv.abs().max(1.0),
                    "{xy:?} axis {axis}: {} against {duv}",
                    slopes.d_duv[axis]
                );
            }
        }
        // Out of range, or no radiator within reach: no value and no slope.
        let far = correlated_color_temperature_slopes(Xy { x: 0.7, y: 0.2 }, Observer::Two);
        assert_eq!(far.d_duv, [0.0; 2]);
    }
}
