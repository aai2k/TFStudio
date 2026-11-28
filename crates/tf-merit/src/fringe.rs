//! Band sample counts set by the fringe spacing of the coating being evaluated.
//!
//! The phase thickness of a layer is `delta = 2 pi n d cos(theta) / lambda` (Macleod,
//! Thin-Film Optical Filters 5th ed., section 9.2, eq. 9.2), so the round-trip phase through
//! a coherent stack at normal incidence, `sum 4 pi n_j d_j / lambda`, advances by `2 pi` over
//!
//! ```text
//! d_lambda = lambda^2 / (2 G),   G = sum d_j n_g,j,   n_g = n - lambda dn/dlambda
//! ```
//!
//! which is the period of the stack's fringes in wavelength. The group index enters because
//! `n` itself falls with `lambda` in a normally dispersive film. Where `n` rises with
//! `lambda` the phase index is kept, so the count is never below the one the phase index
//! gives. Oblique incidence only lengthens the period, so normal incidence is the densest
//! case, and the period is shortest at the short end of a band.
//!
//! With both faces coated the response of the whole part multiplies the front and back
//! responses through the incoherent substrate (Macleod section 2.6.4), and a product of two
//! oscillating responses carries the sum of their frequencies, so the two coatings' `G` add.
//!
//! The count is fixed for the length of a run: a grid that followed every thickness change
//! would make the merit function jump between neighbouring grids.

use crate::context::Context;
use crate::operand::{Kind, Operand};
use crate::sampling::{extremum_search_count, fringe_sample_count, sample_count_override};
use std::collections::HashMap;

/// The count the fringes need: eight per fringe for a band row, three for the search of a
/// band-extremum row.
fn fringe_need(op: &Operand, group_thickness_nm: f64) -> usize {
    if op.kind.is_band_grid_row() {
        fringe_sample_count(op, group_thickness_nm)
    } else {
        extremum_search_count(op, group_thickness_nm)
    }
}

/// `operands` with the sample count of every enabled band average, range target and
/// band-extremum search set from the fringes of the design in `context`. A row without a
/// count of its own gets the fringe count, never coarser than the design-free default and
/// finer than it on a thick coating. One that carries a count keeps it unless the fringes
/// need more, so the count only grows when this is applied again to a design that has grown.
pub fn with_fringe_sample_counts(operands: &[Operand], context: &Context) -> Vec<Operand> {
    let mut group_thickness: HashMap<u64, f64> = HashMap::new();
    operands
        .iter()
        .map(|op| {
            let has_fringe_grid = op.kind.is_band_grid_row() || op.kind.is_extremum_row();
            if !op.enabled || !has_fringe_grid {
                return op.clone();
            }
            let short_end = op.lambda_start.min(if op.lambda_end.is_nan() {
                op.lambda_start
            } else {
                op.lambda_end
            });
            let g = *group_thickness
                .entry(short_end.to_bits())
                .or_insert_with(|| context.group_thickness_nm(short_end));
            let own = sample_count_override(op);
            let need = fringe_need(op, g);
            let count = own.map_or(need, |own| own.max(need));
            if Some(count) == own {
                return op.clone();
            }
            let mut counted = op.clone();
            let count = Some(count as f64);
            if matches!(op.kind, Kind::RangeTarget(_)) {
                counted.ramp_points = count;
            } else {
                counted.band_points = count;
            }
            counted
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_design::{Design, Layer};

    fn rows(values: serde_json::Value) -> Vec<Operand> {
        values
            .as_array()
            .unwrap()
            .iter()
            .map(Operand::from_value)
            .collect()
    }

    #[test]
    fn a_thick_coating_raises_the_count_and_a_row_keeps_a_count_the_fringes_do_not_exceed() {
        let mut design = Design::new("d");
        // Forty layers of 200 nm: G is several micrometres, a fringe a few nanometres.
        design.front_layers = (0..40)
            .map(|i| {
                Layer::new(
                    if i % 2 == 0 {
                        "builtin:TiO2"
                    } else {
                        "builtin:SiO2"
                    },
                    200.0,
                )
            })
            .collect();
        let context = Context::new(&design).unwrap();
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700 },
            { "id": "own", "type": "TAV", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700, "bandPoints": 5000 },
            { "id": "step", "type": "TAV", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700, "flag": -50 },
            { "id": "g", "type": "RGT", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700 },
            { "id": "off", "type": "TAV", "enabled": false, "lambdaStart": 400, "lambdaEnd": 700 },
            { "id": "p", "type": "T", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700 },
            { "id": "min", "type": "TMN", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700 }
        ]));
        let counted = with_fringe_sample_counts(&ops, &context);
        let g = context.group_thickness_nm(400.0);
        assert!(g > 5_000.0);
        assert_eq!(
            counted[0].band_points,
            Some(fringe_sample_count(&ops[0], g) as f64)
        );
        assert!(counted[0].band_points.unwrap() > 151.0);
        // A count of its own is kept while the fringes ask for less.
        assert_eq!(counted[1].band_points, Some(5000.0));
        // A step of its own is exact: its count is the fringe count.
        assert_eq!(counted[2].band_points, Some(7.0));
        assert_eq!(counted[3].ramp_points, counted[0].band_points);
        assert_eq!(counted[3].band_points, None);
        // A disabled row and a single wavelength are left alone.
        assert_eq!(counted[4].band_points, None);
        assert_eq!(counted[5].band_points, None);
        // A worst case searches on three samples per fringe.
        assert_eq!(
            counted[6].band_points,
            Some(extremum_search_count(&ops[6], g) as f64)
        );
    }

    #[test]
    fn a_bare_substrate_leaves_the_default_grid() {
        let context = Context::new(&Design::new("bare")).unwrap();
        let ops = rows(json!([
            { "id": "a", "type": "TAV", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700 }
        ]));
        let counted = with_fringe_sample_counts(&ops, &context);
        assert_eq!(counted[0].band_points, Some(151.0));
    }
}
