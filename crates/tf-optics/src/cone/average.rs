//! The node count rule and the averaging of per-angle results over a cone.

use super::nodes::{ConeNode, cone_nodes};
use super::spec::ConeSpec;

/// The largest change in an averaged R, T or A (as a fraction) accepted when the node count is
/// doubled: 1e-4, one unit in the last place of the percentage the merit table shows (0.01 %).
pub const CONE_AVERAGE_TOLERANCE: f64 = 1e-4;

/// Node counts are doubled only while they stay at or below 480, five doublings of the default
/// 15 grid points. A narrow passband moves by d(lambda)/lambda = sin^2(theta) / (2 n*^2) at
/// incidence theta (Macleod, Thin-Film Optical Filters 5e, section 8.2.5.4, p. 314, eq. 8.39),
/// so at one wavelength its transmission across the cone is a peak far narrower than the cone;
/// a 7+7-pair TiO2/SiO2 Fabry-Perot under a 20 degree cone needs 240 to 480 nodes to average it
/// within the tolerance.
pub const MAX_CONE_NODES: usize = 480;

/// The node set a cone average ended on, the count it came from and the average over it.
#[derive(Clone, Debug)]
pub struct ResolvedCone<A> {
    pub nodes: Vec<ConeNode>,
    pub average: A,
    pub count: usize,
}

/// The node set a cone average uses at axis `axis_deg`, and the average itself.
///
/// Starting from the spec's grid points, the Clenshaw-Curtis count (Clenshaw and Curtis, Numer.
/// Math. 2, 197, 1960) is doubled until two doublings in a row each change the average by no
/// more than `tolerance`, and the count before the last doubling is kept. The last change
/// estimates that count's error; the one before it shows the doubling has reached counts that
/// resolve the integrand. A single agreement does not show that: where a resonance is narrower
/// than the spacing of the rays, two coarse counts can miss it alike and agree by chance (30 and
/// 60 nodes agreeing to 2e-9 while both are 0.3 % off). A change no larger than the rounding of
/// the sums, nodes x 2^-52 for averages of at most 1 (Higham, Accuracy and Stability of Numerical
/// Algorithms, 2nd ed., section 4.2), settles the coarser count on its own: the two counts then
/// agree to the precision the sums carry, as on a smooth spectrum, and no chance agreement on the
/// measured passbands came that close. Doubling stops at [`MAX_CONE_NODES`], keeping the last
/// count.
///
/// - `average_at` gives the average over a node set, of any shape;
/// - `difference_of` the largest absolute difference between two averages;
/// - `nodes_for` the node set of a count (a caller that settles many wavelengths passes a
///   memoized one).
///
/// An inactive cone returns its single node with no comparison.
pub fn resolve_cone_nodes<A, E>(
    spec: &ConeSpec,
    mut nodes_for: impl FnMut(usize) -> Vec<ConeNode>,
    mut average_at: impl FnMut(&[ConeNode]) -> Result<A, E>,
    difference_of: impl Fn(&A, &A) -> f64,
    tolerance: f64,
) -> Result<ResolvedCone<A>, E> {
    let mut count = if spec.is_active() {
        spec.grid_points.min(MAX_CONE_NODES)
    } else {
        1
    };
    let mut nodes = nodes_for(count);
    let mut average = average_at(&nodes)?;
    if nodes.len() <= 1 {
        return Ok(ResolvedCone {
            nodes,
            average,
            count,
        });
    }
    let mut agreed = false;
    while 2 * count <= MAX_CONE_NODES {
        let finer = 2 * count;
        let finer_nodes = nodes_for(finer);
        let finer_average = average_at(&finer_nodes)?;
        let change = difference_of(&average, &finer_average);
        if change <= finer_nodes.len() as f64 * f64::EPSILON || (agreed && change <= tolerance) {
            break;
        }
        agreed = change <= tolerance;
        count = finer;
        nodes = finer_nodes;
        average = finer_average;
    }
    Ok(ResolvedCone {
        nodes,
        average,
        count,
    })
}

/// The node count rule of [`resolve_cone_nodes`] with the cone's own nodes at `axis_deg` and the
/// standard tolerance.
pub fn resolve_cone<A, E>(
    spec: &ConeSpec,
    axis_deg: f64,
    average_at: impl FnMut(&[ConeNode]) -> Result<A, E>,
    difference_of: impl Fn(&A, &A) -> f64,
) -> Result<ResolvedCone<A>, E> {
    resolve_cone_nodes(
        spec,
        |count| cone_nodes(spec, axis_deg, Some(count)),
        average_at,
        difference_of,
        CONE_AVERAGE_TOLERANCE,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::convert::Infallible;

    fn cone(half_angle: f64) -> ConeSpec {
        ConeSpec::from_json(Some(
            &json!({ "enabled": true, "halfAngleDeg": half_angle }),
        ))
    }

    fn mean_of(nodes: &[ConeNode], q: impl Fn(f64) -> f64) -> Result<f64, Infallible> {
        Ok(nodes.iter().map(|n| n.weight * q(n.aoi_deg)).sum())
    }

    #[test]
    fn a_smooth_quantity_settles_on_the_first_count() {
        // cos(theta) is smooth, so the 15-point and 30-point averages agree to rounding.
        let spec = cone(10.0);
        let resolved = resolve_cone(
            &spec,
            0.0,
            |n| mean_of(n, |a| a.to_radians().cos()),
            |a, b| (a - b).abs(),
        )
        .unwrap();
        assert_eq!(resolved.count, 15);
    }

    #[test]
    fn a_resonance_narrower_than_the_ray_spacing_raises_the_count() {
        let spec = cone(20.0);
        let peak = |a: f64| 1.0 / (1.0 + ((a - 12.0) / 0.4).powi(2));
        let resolved =
            resolve_cone(&spec, 0.0, |n| mean_of(n, peak), |a, b| (a - b).abs()).unwrap();
        assert!(
            resolved.count > 15 && resolved.count <= MAX_CONE_NODES,
            "{}",
            resolved.count
        );
    }

    #[test]
    fn an_inactive_cone_is_one_node_and_no_comparison() {
        let spec = ConeSpec::from_json(None);
        let mut calls = 0;
        let resolved = resolve_cone(
            &spec,
            25.0,
            |n| {
                calls += 1;
                mean_of(n, |a| a)
            },
            |a, b| (a - b).abs(),
        )
        .unwrap();
        assert_eq!(
            (calls, resolved.nodes.len(), resolved.average),
            (1, 1, 25.0)
        );
    }
}
