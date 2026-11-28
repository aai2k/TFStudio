use super::super::{environments, scoring};
use super::{error, parse_design};
use serde_json::Value;
use std::sync::Arc;
use tf_design::{Design, Side};
use tf_materials::Catalogs;
use tf_merit::{
    Context, Kind, NeedleDescriptor, NeedleScanSpec, NeedleSite, Operand, analytic_scan_available,
    calc_omf, evaluate_in, needle_slopes, with_fringe_sample_counts,
};
use tf_synth::{Candidate, Place, Scan, Stop, optimal_needle_thickness_by};

struct Group {
    context: Context,
    design: Design,
    rows: Vec<Operand>,
    materials: Vec<String>,
    factors: Vec<f64>,
}

pub(in crate::automation) struct Groups(Vec<Group>);

fn optical(row: &Operand) -> bool {
    row.enabled
        && row.weight > 0.0
        && !matches!(row.kind, Kind::Constant | Kind::Blank | Kind::Dmfs)
        && !row.kind.is_manufacturability(&row.type_code)
}

fn context(design: &Design) -> Result<Context, Value> {
    Context::new(design).map_err(|failure| error(failure.to_string()))
}

fn merit(context: &Context, rows: &[Operand]) -> f64 {
    calc_omf(rows, &evaluate_in(context, rows))
}

fn rms(mut values: impl ExactSizeIterator<Item = f64>) -> f64 {
    let count = values.len();
    if count <= 1 {
        return values.next().unwrap_or(0.0);
    }
    (values.map(|value| value * value).sum::<f64>() / count as f64).sqrt()
}

impl Groups {
    pub(in crate::automation) fn read(
        raw: &Value,
        base: &Design,
        source_rows: &[Value],
        materials: &[String],
        catalogs: &Arc<Catalogs>,
    ) -> Result<Self, Value> {
        let rows: Vec<_> = source_rows.iter().map(Operand::from_value).collect();
        let rows = with_fringe_sample_counts(&rows, &context(base)?);
        Self::read_typed(raw, base, &rows, source_rows, materials, catalogs)
    }

    pub(in crate::automation) fn read_typed(
        raw: &Value,
        base: &Design,
        rows: &[Operand],
        source_rows: &[Value],
        materials: &[String],
        catalogs: &Arc<Catalogs>,
    ) -> Result<Self, Value> {
        if rows.len() != source_rows.len() {
            return Err(error(
                "The merit rows and their environment assignments differ in length",
            ));
        }
        let envs = environments::entries(raw);
        let assigned = scoring::merit_group_rows(source_rows, envs);
        let mut has_rows = false;
        let mut groups = Vec::new();
        for (env, selected) in envs.iter().zip(assigned) {
            if !environments::is_enabled(env) {
                continue;
            }
            has_rows |= selected.iter().any(|&index| rows[index].enabled);
            if !selected.iter().any(|&index| optical(&rows[index])) {
                continue;
            }
            let materialized = environments::materialize(raw, env, "Needle Manual", catalogs)?;
            let design = parse_design(&materialized, catalogs)?;
            let (materials, factors): (Vec<_>, Vec<_>) =
                environments::project_materials(raw, env, base, materials)
                    .into_iter()
                    .unzip();
            for material in &materials {
                design
                    .material(material)
                    .map_err(|failure| error(failure.to_string()))?;
            }
            let mut grouped = rows.to_vec();
            for (index, row) in grouped.iter_mut().enumerate() {
                row.enabled &= selected.contains(&index);
            }
            groups.push(Group {
                context: context(&design)?,
                design,
                rows: grouped,
                materials,
                factors,
            });
        }
        if !has_rows {
            return Err(error(
                "The enabled environments have no merit row the scan scores",
            ));
        }
        Ok(Self(groups))
    }

    fn slopes(
        &self,
        spec: &NeedleScanSpec,
        baseline: &[f64],
        mf0: f64,
        step: f64,
    ) -> Result<Option<Vec<f64>>, Value> {
        let mut gradients = vec![0.0; spec.descriptors.len()];
        if !mf0.is_finite()
            || mf0 <= 1e-12
            || spec
                .descriptors
                .iter()
                .all(|descriptor| descriptor.site == NeedleSite::Gap(0))
            || self
                .0
                .iter()
                .any(|group| !analytic_scan_available(&group.context))
        {
            return Ok(None);
        }
        for (group, &group_merit) in self.0.iter().zip(baseline) {
            if group_merit <= 1e-12 {
                continue;
            }
            let projected = NeedleScanSpec {
                candidates: group.materials.clone(),
                ..spec.clone()
            };
            let Some(slopes) = needle_slopes(&group.context, &group.rows, &projected, step)
                .map_err(|failure| error(failure.to_string()))?
            else {
                return Ok(None);
            };
            // The derivative of RMS is sum(MF_k * dMF_k/dd) / (N * RMS).
            // Each physical probe changes by its environment's factor per recipe nm.
            let divisor = self.0.len() as f64 * mf0 * slopes.weight_sum;
            for ((sum, numerator), descriptor) in gradients
                .iter_mut()
                .zip(slopes.numerators)
                .zip(&spec.descriptors)
            {
                *sum += numerator * group.factors[descriptor.candidate] / divisor;
            }
        }
        Ok(Some(gradients))
    }

    fn merit_with_needle(&self, side: Side, site: Place, material: usize, thickness: f64) -> f64 {
        rms(self.0.iter().map(|group| {
            let design = Candidate {
                side,
                site,
                material: group.materials[material].clone(),
                d_merit: 0.0,
                gradient: 0.0,
            }
            .insert(&group.design, thickness * group.factors[material]);
            Context::new(&design)
                .map(|ctx| merit(&ctx, &group.rows))
                .unwrap_or(f64::INFINITY)
        }))
    }

    pub(in crate::automation) fn scan(
        &self,
        spec: &NeedleScanSpec,
        step: f64,
    ) -> Result<Scan, Value> {
        Ok(self.scan_cancellable(spec, step, Stop::never())?.expect("no stop flag"))
    }

    pub(in crate::automation) fn scan_cancellable(
        &self,
        spec: &NeedleScanSpec,
        step: f64,
        stop: Stop<'_>,
    ) -> Result<Option<Scan>, Value> {
        let baseline: Vec<_> = self
            .0
            .iter()
            .map(|group| merit(&group.context, &group.rows))
            .collect();
        let mf0 = rms(baseline.iter().copied());
        let analytic = self.slopes(spec, &baseline, mf0, step)?;
        let candidates: Vec<_> = spec
            .descriptors
            .iter()
            .enumerate()
            .take_while(|_| !stop.requested())
            .map(|(i, descriptor)| {
                let NeedleDescriptor { site, candidate } = *descriptor;
                let place = match site {
                    NeedleSite::Gap(pos) => Place::Gap(pos),
                    NeedleSite::Inside { layer, fraction } => Place::Inside {
                        layer,
                        fraction: spec.fractions[fraction],
                    },
                };
                let gradient = analytic.as_ref().map_or_else(
                    || (self.merit_with_needle(spec.side, place, candidate, step) - mf0) / step,
                    |gradients| gradients[i],
                );
                Candidate {
                    side: spec.side,
                    material: spec.candidates[candidate].clone(),
                    site: place,
                    d_merit: gradient * step,
                    gradient,
                }
            })
            .collect();
        Ok((!stop.requested()).then_some(Scan {
            merit: mf0,
            candidates,
        }))
    }

    pub(super) fn start(&self, side: Side, site: Place, limit: f64) -> f64 {
        optimal_needle_thickness_by(1.0, 200.0, |thickness| {
            self.merit_with_needle(side, site, 0, thickness)
        })
        .clamp(1.0, limit)
    }
}
