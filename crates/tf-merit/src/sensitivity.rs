//! Which layers the merit function is most sensitive to.
//!
//! For each free layer `j` the merit is read with the layer `d_j` thicker and thinner by `delta`,
//!
//! ```text
//! dMF_j = ( |MF(d_j + delta) - MF0| + |MF(d_j - delta) - MF0| ) / 2
//! ```
//!
//! and the layers are ranked by it, the largest scaled to 100. A refined design sits at a minimum
//! of the merit, where the slope is zero for every free layer, so a central difference would rank
//! the layers on the noise of the last iteration; the mean of the two one-sided changes keeps the
//! curvature, which is what a deposition error costs there. The merit is the optical one: the
//! thickness rows are left out, so a layer a fraction of a nanometre above a lower bound does not
//! top the ranking for the penalty it trips.
//!
//! A design with environments is read in each environment it is scored in, on the design that
//! environment sees, a layer there `factor` times as thick as in the recipe, and the merit is
//! `MF^2 = (1/N) sum MF_k^2` over them.

use crate::context::Context;
use crate::error::MeritError;
use crate::evaluate::evaluate_in;
use crate::fringe::with_fringe_sample_counts;
use crate::merit::calc_omf;
use crate::operand::Operand;
use tf_design::Design;

/// How far each layer is moved.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Perturbation {
    /// The same number of nanometres for every layer.
    Absolute(f64),
    /// A percentage of each layer's own thickness.
    Relative(f64),
}

/// An environment the merit is read in: the design it sees and the rows scored there.
#[derive(Debug, Clone)]
pub struct Scored {
    /// The design as the environment computes it, written without environments.
    pub design: Design,
    /// The positions in the rows given of the ones scored in this environment.
    pub rows: Vec<usize>,
    /// How much thicker each free layer is here than in the recipe, in the order of the
    /// recipe's free layers; a layer past the end of the list has 1.
    pub factors: Vec<f64>,
}

/// One free layer of the ranking.
#[derive(Debug, Clone, PartialEq)]
pub struct LayerRank {
    /// Position among the free layers, counting those a locked layer leaves out.
    pub index: usize,
    /// `front` or `back`.
    pub side: &'static str,
    /// Position in the list of that side.
    pub layer_index: usize,
    pub material: String,
    pub thickness_nm: f64,
    /// The step used, nm.
    pub delta_nm: f64,
    /// The mean change of the merit under the step, either way.
    pub delta_mf_abs: f64,
    /// The same, signed `+` where a thicker layer costs more than a thinner one.
    pub delta_mf: f64,
    /// The change as a percentage of the largest one.
    pub sensitivity: f64,
    pub locked: bool,
}

/// The ranking and the merit it was taken from.
#[derive(Debug, Clone, PartialEq)]
pub struct Sensitivity {
    pub rows: Vec<LayerRank>,
    /// The optical merit of the design as it is.
    pub mf0: f64,
    pub surface_mode: String,
}

/// The merit of one environment's rows, read at thicknesses the layers of its design are moved to.
struct Reading {
    context: Context,
    rows: Vec<Operand>,
    factors: Vec<f64>,
    thicknesses_nm: Vec<f64>,
}

impl Reading {
    fn merit(&self) -> f64 {
        calc_omf(&self.rows, &evaluate_in(&self.context, &self.rows))
    }

    /// The merit with free layer `k` at `thickness_nm` of the recipe.
    fn merit_at(&self, k: usize, thickness_nm: f64) -> f64 {
        let mut thicknesses = self.thicknesses_nm.clone();
        thicknesses[k] = self.factors.get(k).copied().unwrap_or(1.0) * thickness_nm;
        let there = self.context.with_thicknesses(&thicknesses);
        calc_omf(&self.rows, &evaluate_in(&there, &self.rows))
    }
}

/// `sqrt((1/N) sum MF_k^2)` over the merits of the environments: the merit itself for one, 0 for
/// none, as the merit of a design with no row to score is 0.
fn mean_square(merits: &[f64]) -> f64 {
    match merits {
        [] => 0.0,
        [one] => *one,
        _ => (merits.iter().map(|mf| mf * mf).sum::<f64>() / merits.len() as f64).sqrt(),
    }
}

/// The side and the position in its list of free layer `k`, for a design in `surface_mode` whose
/// front coating has `front` layers.
fn site(surface_mode: &str, front: usize, k: usize) -> (&'static str, usize) {
    match surface_mode {
        "back_only" => ("back", k),
        "both_independent" if k >= front => ("back", k - front),
        _ => ("front", k),
    }
}

fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        1.0
    }
}

/// The ranking of the free layers of `design` by how far the merit of `operands` moves when each
/// is off by `perturbation`. `environments` lists the environments to read it in; `None` reads
/// the design alone, every row, and an empty list reads no environment, so the merit is 0. The
/// rows' band samples are set once from the fringes of `design`, so a change of the merit comes
/// from the thickness and not from a change of grid. Locked layers are left out unless
/// `include_locked`.
pub fn layer_sensitivity(
    design: &Design,
    operands: &[Operand],
    environments: Option<&[Scored]>,
    perturbation: Perturbation,
    include_locked: bool,
) -> Result<Sensitivity, MeritError> {
    let base = Context::new(design)?;
    let sampled = with_fringe_sample_counts(operands, &base);
    let readings: Vec<Reading> = match environments {
        None => vec![Reading {
            thicknesses_nm: base.thicknesses_nm(),
            context: base.with_thicknesses(&base.thicknesses_nm()),
            rows: sampled,
            factors: Vec::new(),
        }],
        Some(environments) => environments
            .iter()
            .map(|env| {
                let context = Context::new(&env.design)?;
                Ok(Reading {
                    thicknesses_nm: context.thicknesses_nm(),
                    rows: env
                        .rows
                        .iter()
                        .filter_map(|&i| sampled.get(i).cloned())
                        .collect(),
                    factors: env.factors.clone(),
                    context,
                })
            })
            .collect::<Result<_, MeritError>>()?,
    };
    let combined =
        |at: &dyn Fn(&Reading) -> f64| mean_square(&readings.iter().map(at).collect::<Vec<_>>());
    let mf0 = combined(&|reading| reading.merit());

    let thicknesses = base.thicknesses_nm();
    let locked = base.locked();
    let listed = base.design();
    let mut rows = Vec::new();
    for (k, &thickness_nm) in thicknesses.iter().enumerate() {
        if locked[k] && !include_locked {
            continue;
        }
        let (side, layer_index) = site(base.surface_mode(), base.front_layer_count(), k);
        let layers = if side == "front" {
            &listed.front_layers
        } else {
            &listed.back_layers
        };
        let delta_nm = match perturbation {
            Perturbation::Absolute(nm) => nm.abs().max(1e-6),
            Perturbation::Relative(percent) => (thickness_nm * percent / 100.0).max(1e-6),
        };
        let thicker = combined(&|reading| reading.merit_at(k, thickness_nm + delta_nm));
        let thinner = combined(&|reading| reading.merit_at(k, (thickness_nm - delta_nm).max(0.0)));
        let delta_mf_abs = ((thicker - mf0).abs() + (thinner - mf0).abs()) / 2.0;
        rows.push(LayerRank {
            index: k,
            side,
            layer_index,
            material: layers
                .get(layer_index)
                .and_then(|layer| layer.material.clone())
                .unwrap_or_default(),
            thickness_nm,
            delta_nm,
            delta_mf_abs,
            delta_mf: delta_mf_abs * sign(thicker - thinner),
            sensitivity: 0.0,
            locked: locked[k],
        });
    }
    let largest = rows.iter().fold(0.0, |most: f64, row| {
        if row.delta_mf_abs > most {
            row.delta_mf_abs
        } else {
            most
        }
    });
    if largest > 0.0 {
        for row in &mut rows {
            row.sensitivity = 100.0 * row.delta_mf_abs / largest;
        }
    }
    Ok(Sensitivity {
        rows,
        mf0,
        surface_mode: base.surface_mode().to_string(),
    })
}
