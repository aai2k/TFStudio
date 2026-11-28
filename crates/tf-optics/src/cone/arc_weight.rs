//! The cone's weight at one angle of incidence.
//!
//! The rays at polar angle theta about the surface normal form a ring; the part of it inside a
//! cone of half angle Theta around an axis at gamma is an arc of azimuths |psi| <= psi_m, and on
//! it a ray's angle alpha to the axis follows cos(alpha) = cos(theta) cos(gamma) + sin(theta)
//! sin(gamma) cos(psi) (the spherical law of cosines). The weight W(theta) is the intensity
//! integrated over that arc, which the node rule integrates against in u = 1 - cos(theta).

use super::quadrature::gauss_legendre_on;
use super::spec::{ConeSpec, DEG, Distribution, IntensityRow};

/// Gauss-Legendre points per piece of an arc when the intensity comes from a user table. The
/// table is linear in alpha between its rows and the arc is split at each row, so every piece is
/// smooth. The rows also put kinks in W between the ends of the theta ranges, which converge
/// algebraically in theta; at 160 points the average is within 2e-6 of a brute-force integral
/// over the cone, and the node count rule doubles past that when a filter needs it.
const USER_ARC_POINTS: usize = 16;

/// Half width psi_m (rad) of the arc of azimuths about the normal, at polar angle `theta`, that
/// lies inside a cone of half angle `big_theta` around an axis at `gamma`.
fn arc_half_width(theta: f64, gamma: f64, big_theta: f64) -> f64 {
    let s = theta.sin() * gamma.sin();
    let c0 = big_theta.cos() - theta.cos() * gamma.cos();
    if s.is_nan() || s <= 0.0 {
        return if c0 <= 0.0 { std::f64::consts::PI } else { 0.0 };
    }
    let c = c0 / s;
    if c >= 1.0 {
        0.0
    } else if c <= -1.0 {
        std::f64::consts::PI
    } else {
        c.acos()
    }
}

/// The azimuths in (0, psi_max) where alpha crosses a table row, with 0 and psi_max, ascending.
fn table_cuts(table: &[IntensityRow], cc: f64, ss: f64, psi_max: f64) -> Vec<f64> {
    let mut cuts = vec![0.0, psi_max];
    for row in table {
        let c = ((row.theta_deg * DEG).cos() - cc) / ss;
        let psi = if c > -1.0 && c < 1.0 { c.acos() } else { 0.0 };
        if psi > 0.0 && psi < psi_max {
            cuts.push(psi);
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts
}

/// The integral of I(alpha) over -psi_m..psi_m for a piecewise-linear user table: the arc is cut
/// where alpha crosses a table row, and each piece is integrated by Gauss-Legendre.
fn user_arc_integral(
    spec: &ConeSpec,
    table: &[IntensityRow],
    theta: f64,
    gamma: f64,
    psi_max: f64,
) -> f64 {
    let cc = theta.cos() * gamma.cos();
    let ss = theta.sin() * gamma.sin();
    let alpha_at = |psi: f64| (cc + ss * psi.cos()).clamp(-1.0, 1.0).acos();
    if ss.is_nan() || ss <= 0.0 {
        return 2.0 * psi_max * spec.intensity(alpha_at(0.0));
    }
    let cuts = table_cuts(table, cc, ss, psi_max);
    let mut sum = 0.0;
    for pair in cuts.windows(2) {
        if pair[1] > pair[0] {
            let rule = gauss_legendre_on(pair[0], pair[1], USER_ARC_POINTS);
            for (psi, w) in rule.x.iter().zip(&rule.w) {
                sum += w * spec.intensity(alpha_at(*psi));
            }
        }
    }
    2.0 * sum
}

/// W(theta) for a cone whose axis is at `gamma` and whose half angle is `big_theta` (both rad):
/// the intensity integrated over the cone's arc at `theta`, zero where the ring misses the cone.
/// Uniform and Lambertian (I = cos alpha) have closed forms; a user table is integrated.
pub(crate) fn arc_weight(spec: &ConeSpec, gamma: f64, big_theta: f64, theta: f64) -> f64 {
    let psi_max = arc_half_width(theta, gamma, big_theta);
    if psi_max.is_nan() || psi_max <= 0.0 {
        return 0.0;
    }
    if spec.distribution == Distribution::Lambertian {
        return 2.0
            * (psi_max * theta.cos() * gamma.cos() + theta.sin() * gamma.sin() * psi_max.sin());
    }
    match spec.table() {
        Some(table) => user_arc_integral(spec, table, theta, gamma, psi_max),
        None => 2.0 * psi_max,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn uniform(half_angle: f64) -> ConeSpec {
        ConeSpec::from_json(Some(
            &json!({ "enabled": true, "halfAngleDeg": half_angle }),
        ))
    }

    #[test]
    fn a_cone_about_the_normal_is_a_full_ring_inside_its_half_angle() {
        let spec = uniform(10.0);
        let big = 10.0 * DEG;
        assert!(
            (arc_weight(&spec, 0.0, big, 5.0 * DEG) - 2.0 * std::f64::consts::PI).abs() < 1e-12
        );
        assert_eq!(arc_weight(&spec, 0.0, big, 11.0 * DEG), 0.0);
    }

    #[test]
    fn a_tilted_cone_meets_a_ring_in_an_arc() {
        let spec = uniform(10.0);
        let (gamma, big) = (30.0 * DEG, 10.0 * DEG);
        assert_eq!(arc_weight(&spec, gamma, big, 15.0 * DEG), 0.0);
        let at_axis = arc_weight(&spec, gamma, big, 30.0 * DEG);
        assert!(at_axis > 0.0 && at_axis < 2.0 * std::f64::consts::PI);
    }

    #[test]
    fn a_flat_user_table_weighs_like_the_uniform_cone() {
        let flat = ConeSpec::from_json(Some(&json!({
            "enabled": true, "halfAngleDeg": 10, "distribution": "user",
            "userTable": [{ "theta": 0, "intensity": 3 }, { "theta": 10, "intensity": 3 }],
        })));
        let (gamma, big) = (30.0 * DEG, 10.0 * DEG);
        let reference = uniform(10.0);
        for degrees in [22.0, 30.0, 38.0] {
            let theta = degrees * DEG;
            let expected = 3.0 * arc_weight(&reference, gamma, big, theta);
            assert!(
                (arc_weight(&flat, gamma, big, theta) - expected).abs() < 1e-10 * expected.max(1.0)
            );
        }
    }
}
