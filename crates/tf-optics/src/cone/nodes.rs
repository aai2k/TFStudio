//! Cone quadrature nodes.
//!
//! Every evaluated quantity depends on a ray only through its angle of incidence theta (s and p
//! are taken in each ray's own plane of incidence), so the cone average collapses from a double
//! integral over the cone to a single one over theta. With u = 1 - cos(theta), du = sin(theta)
//! dtheta, the solid-angle element is d(Omega) = du dpsi, psi the azimuth about the surface
//! normal, and
//!
//! ```text
//!        integral Q(theta) W(u) du
//!   Q = --------------------------,   W(u) = integral I(alpha(theta, psi)) dpsi over the arc inside the cone,
//!          integral W(u) du
//! ```
//!
//! where alpha is a ray's angle to the cone axis and I(alpha) the intensity across the cone
//! ([`super::arc_weight`]). u is the variable a tilted filter's shift follows: its passband
//! moves by d(lambda)/lambda = sin^2(theta) / (2 n*^2) (Macleod, Thin-Film Optical Filters 5e,
//! section 8.2.5.4, eq. 8.39), and sin^2(theta) = u (2 - u); for a uniform cone about the normal
//! W is constant in u and the integrand is the Lorentzian of Macleod's eq. 8.44.
//!
//! Only rays at theta < 90 degrees reach the coating. The integral runs over u <= 1, so a cone
//! that reaches past grazing contributes the part of it that meets the surface, normalized over
//! that part alone.
//!
//! Where the arc shrinks to nothing (the cone's edge in the plane of incidence) or first stops
//! being a full circle (a cone that contains the normal), W has a square-root end. Those
//! intervals are integrated in t, u = c - h cos t, which turns the square root into an analytic
//! factor; intervals whose ends are regular are integrated in u directly. The rule in either
//! variable is Clenshaw-Curtis ([`super::quadrature`]): its points for a count n are among those
//! for 2n, so doubling the count re-evaluates nothing already evaluated.

use super::arc_weight::arc_weight;
use super::quadrature::clenshaw_curtis;
use super::spec::{ConeSpec, DEG, RAD};
use std::f64::consts::FRAC_PI_2;

/// One ray of the cone's quadrature.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConeNode {
    /// Angle of incidence in degrees, below 90.
    pub aoi_deg: f64,
    /// Share of the cone's intensity; the weights of a set add to 1.
    pub weight: f64,
}

/// A range of theta the integral is split into and how its ends behave.
struct Interval {
    lo: f64,
    hi: f64,
    /// Integrated in t, with the square-root ends removed.
    cos_mapped: bool,
}

/// The theta ranges the integral is split into. A cone that contains the normal (gamma < Theta)
/// is a full ring out to Theta - gamma and a partial arc beyond; a cone clear of the normal is a
/// partial arc throughout. Every range stops at 90 degrees, and a range that ends there is
/// integrated in t, whose rule puts no point on its ends, so no ray is evaluated at grazing.
fn theta_intervals(gamma: f64, big_theta: f64) -> Vec<Interval> {
    let top = (gamma + big_theta).min(FRAC_PI_2);
    if gamma < big_theta {
        let ring = (big_theta - gamma).min(FRAC_PI_2);
        let mut out = vec![Interval {
            lo: 0.0,
            hi: ring,
            cos_mapped: ring >= FRAC_PI_2,
        }];
        if top > ring {
            out.push(Interval {
                lo: ring,
                hi: top,
                cos_mapped: true,
            });
        }
        return out;
    }
    if gamma - big_theta < top {
        vec![Interval {
            lo: gamma - big_theta,
            hi: top,
            cos_mapped: true,
        }]
    } else {
        Vec::new()
    }
}

/// 1 - cos(theta) without cancellation.
fn u_of(theta: f64) -> f64 {
    2.0 * (theta / 2.0).sin().powi(2)
}

fn theta_of(u: f64) -> f64 {
    2.0 * (u.max(0.0) / 2.0).sqrt().asin()
}

/// The nodes (theta in rad, weight not yet normalized) of one theta range: the Clenshaw-Curtis
/// rule with `n` intervals, in u, or in t in [0, pi] with u = c - h cos t, where the factor sin t
/// zeroes both end points.
fn interval_nodes(iv: &Interval, n: usize, weight_at: &impl Fn(f64) -> f64) -> Vec<(f64, f64)> {
    let (u0, u1) = (u_of(iv.lo), u_of(iv.hi));
    let rule = clenshaw_curtis(n);
    let mut out = Vec::new();
    if iv.cos_mapped {
        let c = (u0 + u1) / 2.0;
        let h = (u1 - u0) / 2.0;
        for k in 1..n {
            let t = FRAC_PI_2 * (1.0 + rule.x[k]);
            let theta = theta_of(c - h * t.cos());
            out.push((
                theta,
                rule.w[k] * FRAC_PI_2 * h * t.sin() * weight_at(theta),
            ));
        }
        return out;
    }
    let mid = (u0 + u1) / 2.0;
    let half = (u1 - u0) / 2.0;
    for k in 0..=n {
        let theta = theta_of(mid + half * rule.x[k]);
        out.push((theta, rule.w[k] * half * weight_at(theta)));
    }
    out
}

/// Quadrature nodes for a cone of the given spec around an axis at `axis_deg` incidence, `count`
/// rule intervals per theta range (the spec's grid points by default). The weights add to 1 and
/// every angle is below 90 degrees.
///
/// - An inactive spec gives one node at the axis with weight 1, so the evaluation that follows
///   is the no-cone one.
/// - A cone about the normal gives `count + 1` nodes; one clear of the normal, `count - 1`.
/// - A tilted cone that contains the normal gives both ranges, `2 count` nodes.
pub fn cone_nodes(spec: &ConeSpec, axis_deg: f64, count: Option<usize>) -> Vec<ConeNode> {
    let at_axis = || {
        vec![ConeNode {
            aoi_deg: axis_deg,
            weight: 1.0,
        }]
    };
    if !spec.is_active() {
        return at_axis();
    }
    let big_theta = spec.half_angle_deg * DEG;
    let gamma = (if axis_deg.is_nan() { 0.0 } else { axis_deg }).abs() * DEG;
    let weight_at = |theta: f64| arc_weight(spec, gamma, big_theta, theta);
    let n = count.unwrap_or(spec.grid_points).max(1);

    let mut out = Vec::new();
    let mut sum = 0.0;
    for iv in theta_intervals(gamma, big_theta) {
        for (theta, weight) in interval_nodes(&iv, n, &weight_at) {
            if weight > 0.0 {
                out.push(ConeNode {
                    aoi_deg: theta * RAD,
                    weight,
                });
                sum += weight;
            }
        }
    }
    if sum.is_nan() || sum <= 0.0 || out.is_empty() {
        return at_axis();
    }
    let inverse = 1.0 / sum;
    for node in &mut out {
        node.weight *= inverse;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn spec(raw: serde_json::Value) -> ConeSpec {
        ConeSpec::from_json(Some(&raw))
    }

    #[test]
    fn an_inactive_cone_is_the_axis_ray_alone() {
        let nodes = cone_nodes(
            &spec(json!({ "enabled": false, "halfAngleDeg": 10 })),
            25.0,
            None,
        );
        assert_eq!(
            nodes,
            [ConeNode {
                aoi_deg: 25.0,
                weight: 1.0
            }]
        );
    }

    #[test]
    fn the_weights_add_to_one_and_every_ray_meets_the_surface() {
        for (axis, half) in [
            (0.0, 10.0),
            (30.0, 10.0),
            (5.0, 12.0),
            (85.0, 20.0),
            (0.0, 60.0),
        ] {
            let nodes = cone_nodes(
                &spec(json!({ "enabled": true, "halfAngleDeg": half })),
                axis,
                None,
            );
            let sum: f64 = nodes.iter().map(|n| n.weight).sum();
            assert!((sum - 1.0).abs() < 1e-12, "axis {axis}, half angle {half}");
            assert!(nodes.iter().all(|n| n.aoi_deg >= 0.0 && n.aoi_deg < 90.0));
        }
    }

    #[test]
    fn a_cone_about_the_normal_has_one_node_more_than_its_count_and_a_tilted_one_fewer() {
        let raw =
            |half: f64| spec(json!({ "enabled": true, "halfAngleDeg": half, "gridPoints": 15 }));
        assert_eq!(cone_nodes(&raw(10.0), 0.0, None).len(), 16);
        assert_eq!(cone_nodes(&raw(10.0), 30.0, None).len(), 14);
        assert_eq!(cone_nodes(&raw(10.0), 5.0, None).len(), 30);
    }

    #[test]
    fn the_nodes_of_a_count_are_among_those_of_twice_the_count() {
        let cone = spec(json!({ "enabled": true, "halfAngleDeg": 12 }));
        for axis in [0.0, 30.0] {
            let fine: Vec<u64> = cone_nodes(&cone, axis, Some(30))
                .iter()
                .map(|n| n.aoi_deg.to_bits())
                .collect();
            for node in cone_nodes(&cone, axis, Some(15)) {
                assert!(
                    fine.contains(&node.aoi_deg.to_bits()),
                    "axis {axis}: {}",
                    node.aoi_deg
                );
            }
        }
    }

    #[test]
    fn the_mean_angle_of_a_uniform_cone_is_known_in_closed_form() {
        // Over a cone of half angle Theta about the normal the solid angle is uniform in
        // u = 1 - cos(theta), so the mean of u is (1 - cos Theta) / 2.
        let half = 20.0;
        let nodes = cone_nodes(
            &spec(json!({ "enabled": true, "halfAngleDeg": half })),
            0.0,
            Some(8),
        );
        let mean: f64 = nodes
            .iter()
            .map(|n| n.weight * (1.0 - (n.aoi_deg * DEG).cos()))
            .sum();
        assert!((mean - (1.0 - (half * DEG).cos()) / 2.0).abs() < 1e-14);
    }
}
