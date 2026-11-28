mod candidate;
pub use candidate::score_in_environments;

use crate::bounds::{half_wave_spans, residual_gradient};
use crate::error::RefineError;
use tf_design::Design;
use tf_merit::{
    Context, Differences, Evaluation, HessianModel, Kind, NewtonSystem, Operand, calc_mf, calc_omf,
    evaluate_in, jacobian, residuals, weight_denominator,
};

/// The rows and deposited coating of one environment. Thickness factors are in the order of
/// [`Context::thicknesses_nm`], including locked layers.
pub struct EnvironmentGroup {
    pub design: Design,
    pub rows: Vec<usize>,
    pub factors: Vec<f64>,
    pub base: bool,
}

impl EnvironmentGroup {
    /// Keeps row positions and disables rows assigned to another environment.
    pub fn select_rows(&self, rows: &[Operand]) -> Vec<Operand> {
        let mut out = rows.to_vec();
        for (index, row) in out.iter_mut().enumerate() {
            row.enabled &= self.rows.contains(&index);
        }
        out
    }

    /// Whether an enabled row of positive weight contributes to this environment's merit.
    pub fn has_weighted_rows(&self, rows: &[Operand]) -> bool {
        self.rows
            .iter()
            .filter_map(|&index| rows.get(index))
            .any(scores)
    }
}

fn scores(row: &Operand) -> bool {
    let has_residual = !matches!(row.kind, Kind::Blank | Kind::Dmfs | Kind::Constant);
    has_residual && row.enabled && row.weight > 0.0
}

pub(crate) struct Group {
    pub(crate) context: Context,
    pub(crate) rows: Vec<Operand>,
    pub(crate) factors: Vec<f64>,
    pub(crate) optical: bool,
}

impl Group {
    fn at(&self, recipe_nm: &[f64]) -> Context {
        let deposited_nm: Vec<_> = recipe_nm
            .iter()
            .zip(&self.factors)
            .map(|(d, f)| d * f)
            .collect();
        self.context.with_thicknesses(&deposited_nm)
    }
}

pub(crate) struct Grouped(pub(crate) Vec<Group>);

impl Grouped {
    fn merits(&self, recipe_nm: &[f64]) -> (f64, f64) {
        let points = self.evaluate(recipe_nm);
        let total = self.mean_merit(false, |i, group| calc_mf(&group.rows, &points[i].1, false));
        let optical = self.mean_merit(true, |i, group| calc_omf(&group.rows, &points[i].1));
        (total, optical)
    }

    pub(crate) fn spans(&self, variables: usize) -> Vec<f64> {
        let mut spans = vec![f64::INFINITY; variables];
        for group in &self.0 {
            let there = half_wave_spans(&group.rows, &group.context.variable_materials());
            for ((span, there), factor) in spans.iter_mut().zip(there).zip(&group.factors) {
                *span = span.min(there / factor);
            }
        }
        spans
    }

    pub(crate) fn merit(&self, recipe_nm: &[f64], optical: bool) -> f64 {
        self.mean_merit(optical, |_, group| {
            let eval = evaluate_in(&group.at(recipe_nm), &group.rows);
            if optical {
                calc_omf(&group.rows, &eval)
            } else {
                calc_mf(&group.rows, &eval, false)
            }
        })
    }

    fn mean_merit(&self, optical: bool, mut score: impl FnMut(usize, &Group) -> f64) -> f64 {
        let mut merits = self
            .0
            .iter()
            .enumerate()
            .filter(|(_, group)| !optical || group.optical)
            .map(|(index, group)| score(index, group));
        let Some(first) = merits.next() else {
            return 0.0;
        };
        let Some(second) = merits.next() else {
            return first;
        };
        let (sum, count) = merits.fold(
            (first * first + second * second, 2),
            |(sum, count), value| (sum + value * value, count + 1),
        );
        (sum / f64::from(count)).sqrt()
    }

    fn evaluate(&self, recipe_nm: &[f64]) -> Vec<(Context, Evaluation)> {
        self.0
            .iter()
            .map(|group| {
                let context = group.at(recipe_nm);
                let evaluation = evaluate_in(&context, &group.rows);
                (context, evaluation)
            })
            .collect()
    }

    // Normalize each group's residual norm by its weight denominator.
    // The common mean denominator gives a single-group objective a scale of one.
    fn scales(&self, points: &[(Context, Evaluation)]) -> Vec<f64> {
        let weights: Vec<_> = self
            .0
            .iter()
            .zip(points)
            .map(|(group, (_, eval))| weight_denominator(&group.rows, eval, false))
            .collect();
        let count = weights.len() as f64;
        let mean = weights.iter().sum::<f64>() / count.max(1.0);
        weights
            .into_iter()
            .map(|weight| {
                if weight > 0.0 {
                    (mean / (count * weight)).sqrt()
                } else {
                    0.0
                }
            })
            .collect()
    }

    fn residuals_at(
        &self,
        points: &[(Context, Evaluation)],
        scales: &[f64],
    ) -> Result<Vec<f64>, RefineError> {
        let mut out = Vec::new();
        for ((group, (_, evaluation)), scale) in self.0.iter().zip(points).zip(scales) {
            out.extend(
                residuals(&group.rows, evaluation)?
                    .into_iter()
                    .map(|r| r * scale),
            );
        }
        Ok(out)
    }

    pub(crate) fn residuals(&self, recipe_nm: &[f64]) -> Result<Vec<f64>, RefineError> {
        let points = self.evaluate(recipe_nm);
        self.residuals_at(&points, &self.scales(&points))
    }

    pub(crate) fn score_residuals(
        &self,
        recipe_nm: &[f64],
        trial: bool,
    ) -> Result<(f64, f64), RefineError> {
        let points = self.evaluate(recipe_nm);
        let merit = self.mean_merit(false, |i, group| calc_mf(&group.rows, &points[i].1, false));
        if trial && !merit.is_finite() {
            return Ok((f64::INFINITY, merit));
        }
        let r = self.residuals_at(&points, &self.scales(&points))?;
        Ok((0.5 * crate::linalg::dot(&r, &r), merit))
    }

    fn analytic(
        &self,
        points: &[(Context, Evaluation)],
        scales: &[f64],
        free: &[usize],
    ) -> Result<Option<Vec<Vec<f64>>>, RefineError> {
        let mut out = Vec::new();
        for ((group, (context, eval)), scale) in self.0.iter().zip(points).zip(scales) {
            let Some(mut block) = jacobian(context, &group.rows, eval, free)? else {
                return Ok(None);
            };
            for row in &mut block {
                for (value, &variable) in row.iter_mut().zip(free) {
                    *value *= scale * group.factors[variable];
                }
            }
            out.extend(block);
        }
        Ok(Some(out))
    }

    pub(crate) fn linearize(
        &self,
        recipe_nm: &[f64],
        free: &[usize],
        differences: &Differences,
    ) -> Result<(Vec<f64>, Vec<Vec<f64>>), RefineError> {
        let points = self.evaluate(recipe_nm);
        let scales = self.scales(&points);
        let residuals = self.residuals_at(&points, &scales)?;
        let jacobian = match self
            .analytic(&points, &scales, free)?
            .filter(|j| j.len() == residuals.len())
        {
            Some(jacobian) => jacobian,
            None => self.difference_columns(recipe_nm, free, differences, residuals.len())?,
        };
        Ok((residuals, jacobian))
    }

    // The finite difference is taken on the recipe, so a variable moves by f * h in each
    // deposited stack and still observes the recipe's thickness box.
    fn difference_columns(
        &self,
        recipe_nm: &[f64],
        free: &[usize],
        differences: &Differences,
        rows: usize,
    ) -> Result<Vec<Vec<f64>>, RefineError> {
        let mut jacobian = vec![vec![0.0; free.len()]; rows];
        for (column, &k) in free.iter().enumerate() {
            let (up, down, distance) = difference_points(recipe_nm, k, differences);
            if distance > 0.0 {
                let up = self.residuals(&up)?;
                let down = self.residuals(&down)?;
                for ((row, up), down) in jacobian.iter_mut().zip(up).zip(down) {
                    row[column] = (up - down) / distance;
                }
            }
        }
        Ok(jacobian)
    }

    pub(crate) fn gradient(
        &self,
        recipe_nm: &[f64],
        free: &[usize],
        differences: &Differences,
    ) -> Result<Vec<f64>, RefineError> {
        let mut result = vec![0.0; recipe_nm.len()];
        let points = self.evaluate(recipe_nm);
        let scales = self.scales(&points);
        let residuals = self.residuals_at(&points, &scales)?;
        let ssr: f64 = residuals.iter().map(|r| r * r).sum();
        if ssr == 0.0 {
            return Ok(result);
        }
        if let Some(jacobian) = self.analytic(&points, &scales, free)? {
            let merit =
                self.mean_merit(false, |i, group| calc_mf(&group.rows, &points[i].1, false));
            for (&k, value) in free.iter().zip(residual_gradient(&jacobian, &residuals)) {
                result[k] = value * merit / ssr;
            }
        } else {
            for &k in free {
                let (up, down, distance) = difference_points(recipe_nm, k, differences);
                if distance > 0.0 {
                    result[k] = (self.merit(&up, false) - self.merit(&down, false)) / distance;
                }
            }
        }
        Ok(result)
    }

    pub(crate) fn newton(
        &self,
        recipe_nm: &[f64],
        free: &[usize],
        differences: &Differences,
    ) -> Result<NewtonSystem, RefineError> {
        let (residuals, jacobian) = self.linearize(recipe_nm, free, differences)?;
        let n = free.len();
        let mut hessian = vec![vec![0.0; n]; n];
        for row in &jacobian {
            for (i, h) in hessian.iter_mut().enumerate() {
                for (j, value) in h.iter_mut().enumerate().skip(i) {
                    *value += row[i] * row[j];
                }
            }
        }
        for i in 0..n {
            for j in 0..i {
                hessian[i][j] = hessian[j][i];
            }
        }
        Ok(NewtonSystem {
            hessian,
            gradient: if jacobian.is_empty() {
                vec![0.0; n]
            } else {
                residual_gradient(&jacobian, &residuals)
            },
            model: HessianModel::GaussNewton,
        })
    }
}

fn difference_points(
    recipe_nm: &[f64],
    k: usize,
    differences: &Differences,
) -> (Vec<f64>, Vec<f64>, f64) {
    let h = differences.step_nm.max(recipe_nm[k].abs() * 1e-4);
    let mut up = recipe_nm.to_vec();
    let mut down = recipe_nm.to_vec();
    up[k] = (recipe_nm[k] + h).min(differences.max_nm);
    down[k] = (recipe_nm[k] - h).max(differences.min_nm);
    let distance = up[k] - down[k];
    (up, down, distance)
}
