//! The slope of the merit function in the thickness of a needle, at every place a needle could
//! go. See Tikhonravov, Trubetskov and DeBell, Appl. Opt. 35,
//! 5493 (1996), and Sullivan and Dobrowolski, Appl. Opt. 35, 5484 (1996).
//!
//! A needle of material `m` and thickness `d` at a place of the coating changes the merit
//! `MF = sqrt(SSR / W)`, `SSR = sum r_s^2`, by `dMF/dd = sum r_s dr_s/dd / (MF W)` at `d = 0`. The
//! slopes `dr_s/dd` come by the chain rule that gives the slopes in the layer thicknesses, with
//! the derivatives of R, T and A in a needle in place of those in a layer
//! ([`tf_optics::needle_scan_at`]). A row whose chain is not worked out for a needle (a phase,
//! group delay or ellipsometric row, the peak field, and the thickness rows and the math rows
//! reading them) is differenced on its own: for each place a needle of `delta_nm` goes in and the
//! row is read again, `sum r dr/dd` being `(t(delta) - t(0)) / (2 delta)` for its term
//! `t = w (r / sigma)^2` of the sum of squares.
//!
//! The merit is the optical merit: the thickness rows (TT, MNT, MXT) are left out, as every
//! scan of a synthesis leaves them.

use crate::context::Context;
use crate::error::MeritError;
use crate::evaluate::evaluate_in;
use crate::jacobian::rows_for;
use crate::merit::{calc_omf, operand_residual, residual_scales, weight_denominator};
use crate::operand::{Kind, Operand};
use crate::residual::{residual_counts, residuals};
use tf_design::{Design, Side};

/// A place a needle goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NeedleSite {
    /// Before the layer of the coating listed at this position; the last is after the last layer.
    Gap(usize),
    /// Inside a layer, at the `fraction`-th of the fractions of the scan.
    Inside { layer: usize, fraction: usize },
}

/// One needle: a place and the material, the `candidate`-th of the scan's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NeedleDescriptor {
    pub site: NeedleSite,
    pub candidate: usize,
}

/// What a needle scan looks at.
#[derive(Clone, Debug, PartialEq)]
pub struct NeedleScanSpec {
    /// The coating a needle goes into.
    pub side: Side,
    /// The ids of the materials a needle may be made of.
    pub candidates: Vec<String>,
    /// The places inside a layer, 0 to 1 from the start of its listing.
    pub fractions: Vec<f64>,
    /// Every needle tried: the gaps, then the places inside layers.
    pub descriptors: Vec<NeedleDescriptor>,
}

/// Whether splitting a host of `thickness_nm` at `fraction` leaves both halves at least `d_min_nm`
/// thick. A split that leaves a half below the floor is no place for a needle: the refinement
/// would lift that half to the floor before the needle was scored. The relative 1e-12 absorbs the
/// rounding of `fraction * thickness_nm`, so a split landing on the floor is kept.
pub fn split_fits(thickness_nm: f64, fraction: f64, d_min_nm: f64) -> bool {
    if d_min_nm.is_nan() || d_min_nm <= 0.0 {
        return true;
    }
    let floor = d_min_nm * (1.0 - 1e-12);
    fraction * thickness_nm >= floor && (1.0 - fraction) * thickness_nm >= floor
}

impl NeedleScanSpec {
    /// The scan of `side` of `design` for needles of `candidates`: a gap at every position for
    /// every candidate, then in every layer, at every fraction that leaves both halves at least
    /// `d_min_nm` thick, a needle of every candidate that is not the host's own (that insertion
    /// changes nothing).
    pub fn for_design(
        design: &Design,
        side: Side,
        candidates: &[String],
        fractions: &[f64],
        d_min_nm: f64,
    ) -> NeedleScanSpec {
        let layers = match side {
            Side::Front => &design.front_layers,
            Side::Back => &design.back_layers,
        };
        let mut descriptors = Vec::new();
        for position in 0..=layers.len() {
            for candidate in 0..candidates.len() {
                descriptors.push(NeedleDescriptor {
                    site: NeedleSite::Gap(position),
                    candidate,
                });
            }
        }
        for (layer, host) in layers.iter().enumerate() {
            for (fraction, &at) in fractions.iter().enumerate() {
                if !split_fits(host.thickness_nm(), at, d_min_nm) {
                    continue;
                }
                for (candidate, id) in candidates.iter().enumerate() {
                    if Some(id.as_str()) != host.material.as_deref() {
                        descriptors.push(NeedleDescriptor {
                            site: NeedleSite::Inside { layer, fraction },
                            candidate,
                        });
                    }
                }
            }
        }
        NeedleScanSpec {
            side,
            candidates: candidates.to_vec(),
            fractions: fractions.to_vec(),
            descriptors,
        }
    }

    /// The design with the needle `descriptor` names, `thickness_nm` thick, put in.
    pub fn insert(
        &self,
        design: &Design,
        descriptor: &NeedleDescriptor,
        thickness_nm: f64,
    ) -> Design {
        let material = &self.candidates[descriptor.candidate];
        match descriptor.site {
            NeedleSite::Gap(position) => {
                design.with_needle(self.side, position, material, thickness_nm)
            }
            NeedleSite::Inside { layer, fraction } => design.with_needle_inside(
                self.side,
                layer,
                self.fractions[fraction],
                material,
                thickness_nm,
            ),
        }
    }
}

/// The optical merit of a design, the weight sum it is normalized by, and `sum r dr/dd` of every
/// needle of a scan.
#[derive(Clone, Debug, PartialEq)]
pub struct NeedleSlopes {
    /// The optical merit.
    pub merit: f64,
    /// The sum of the weights the merit is normalized by.
    pub weight_sum: f64,
    /// `sum r dr/dd` of each descriptor of the scan, in its order; the slope of the merit is
    /// this over `merit * weight_sum`.
    pub numerators: Vec<f64>,
}

/// Whether the analytic scan supports the context's surface layout.
pub fn analytic_scan_available(context: &Context) -> bool {
    let one_side = matches!(context.surface_mode(), "front_only" | "back_only");
    !(context.is_full_system() && one_side)
}

/// The slopes of the optical merit of `operands` on `context` in the thickness of every needle
/// of `spec`, with `delta_nm` the needle the rows without an exact slope are differenced with.
/// None where the analytic scan cannot run: it is not available for the context
/// ([`analytic_scan_available`]), the coating or the candidates are empty, a row cannot be
/// scored, or the merit is already 0.
pub fn needle_slopes(
    context: &Context,
    operands: &[Operand],
    spec: &NeedleScanSpec,
    delta_nm: f64,
) -> Result<Option<NeedleSlopes>, MeritError> {
    if !analytic_scan_available(context) || spec.candidates.is_empty() {
        return Ok(None);
    }
    let evaluation = evaluate_in(context, operands);
    if evaluation.has_errors() {
        return Ok(None);
    }
    let merit = calc_omf(operands, &evaluation);
    let weight_sum = weight_denominator(operands, &evaluation, true);
    if merit.is_nan() || merit <= 1e-12 || weight_sum.is_nan() || weight_sum <= 0.0 {
        return Ok(None);
    }

    // A row adds nothing when it is a thickness row, has no weight, or every residual of it is 0
    // (an inequality that holds), so none of those is differentiated.
    let r = residuals(operands, &evaluation)?;
    let counts = residual_counts(operands, &evaluation);
    let mut start = Vec::with_capacity(operands.len());
    let mut at = 0;
    for &count in &counts {
        start.push(at);
        at += count;
    }
    let wanted: Vec<bool> = operands
        .iter()
        .enumerate()
        .map(|(i, op)| {
            op.enabled
                && !matches!(op.kind, Kind::Constraint { .. } | Kind::TotalThickness)
                && op.weight > 0.0
                && counts[i] > 0
                && r[start[i]..start[i] + counts[i]].iter().any(|&x| x != 0.0)
        })
        .collect();

    let scanning = context.with_needles(spec.clone())?;
    let free: Vec<usize> = (0..spec.descriptors.len()).collect();
    let rows = rows_for(&scanning, operands, &evaluation, &free, &wanted)?;
    let mut numerators = vec![0.0; spec.descriptors.len()];
    let mut differenced = Vec::new();
    for (i, row) in rows.into_iter().enumerate() {
        if !wanted[i] {
            continue;
        }
        match row {
            Some(row) => {
                for (s, slopes) in row.iter().enumerate() {
                    let residual = r[start[i] + s];
                    if residual == 0.0 {
                        continue;
                    }
                    for (d, slope) in slopes.iter().enumerate() {
                        numerators[d] += residual * slope;
                    }
                }
            }
            None => differenced.push(i),
        }
    }
    if !differenced.is_empty() {
        add_differences(
            context,
            operands,
            spec,
            delta_nm,
            &evaluation,
            &differenced,
            &mut numerators,
        )?;
    }
    Ok(Some(NeedleSlopes {
        merit,
        weight_sum,
        numerators,
    }))
}

/// `w (r / sigma)^2` of a row at `value`, the term the merit adds; infinite where the row has no
/// finite value.
fn squared_term(op: &Operand, value: Option<f64>, sigma: f64) -> f64 {
    let Some(value) = value else {
        return f64::INFINITY;
    };
    let miss = operand_residual(op, value) / sigma;
    let term = op.weight * miss * miss;
    if term.is_finite() {
        term
    } else {
        f64::INFINITY
    }
}

/// Adds the differenced numerator of each row in `rows` to every descriptor.
fn add_differences(
    context: &Context,
    operands: &[Operand],
    spec: &NeedleScanSpec,
    delta_nm: f64,
    base: &crate::evaluate::Evaluation,
    rows: &[usize],
    numerators: &mut [f64],
) -> Result<(), MeritError> {
    let sigmas = residual_scales(operands);
    let at_base: Vec<f64> = rows
        .iter()
        .map(|&i| squared_term(&operands[i], base.values[i], sigmas[i]))
        .collect();
    for (d, descriptor) in spec.descriptors.iter().enumerate() {
        let perturbed = spec.insert(context.design(), descriptor, delta_nm);
        let there = Context::new(&perturbed)?;
        there.hold_cone_grids_from(context);
        let evaluation = evaluate_in(&there, operands);
        for (n, &i) in rows.iter().enumerate() {
            let term = squared_term(&operands[i], evaluation.values[i], sigmas[i]);
            numerators[d] += if term == f64::INFINITY {
                f64::INFINITY
            } else {
                (term - at_base[n]) / (2.0 * delta_nm)
            };
        }
    }
    Ok(())
}
