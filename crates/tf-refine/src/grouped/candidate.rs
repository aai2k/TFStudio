use super::{EnvironmentGroup, Group, Grouped, scores};
use crate::engine::{Engine, Options};
use crate::error::RefineError;
use std::sync::Arc;
use tf_design::Design;
use tf_merit::{Context, Operand, calc_mf, calc_omf, evaluate_in};

fn candidate_groups(
    base: &Context,
    rows: &[Operand],
    environments: Vec<EnvironmentGroup>,
) -> Result<(Vec<Operand>, Option<Arc<Grouped>>), RefineError> {
    let variables = base.thicknesses_nm().len();
    let mut groups = Vec::new();
    let mut uses_base = false;
    for env in environments {
        if !env.has_weighted_rows(rows) {
            continue;
        }
        let rows = env.select_rows(rows);
        let context = Context::new(&env.design)?;
        let same_layout = context.thicknesses_nm().len() == variables
            && context.surface_mode() == base.surface_mode()
            && context.front_layer_count() == base.front_layer_count();
        let valid_factors = env.factors.len() == variables
            && env
                .factors
                .iter()
                .all(|&factor| factor.is_finite() && factor > 0.0);
        if !same_layout || !valid_factors {
            return Err(RefineError::Settings(
                "invalid environment layer mapping".into(),
            ));
        }
        let optical = rows
            .iter()
            .any(|row| scores(row) && !row.kind.is_manufacturability(&row.type_code));
        uses_base |= env.base;
        groups.push(Group {
            context,
            rows,
            factors: env.factors,
            optical,
        });
    }
    if uses_base && groups.len() == 1 {
        return Ok((groups.remove(0).rows, None));
    }
    Ok((Vec::new(), Some(Arc::new(Grouped(groups)))))
}

impl Engine {
    /// Starts an engine on the supplied recipe and environment stacks. `rows` already hold
    /// the run's sampling grid. The caller supplies new stacks after each change in topology.
    pub fn new_in_environments(
        design: &Design,
        rows: &[Operand],
        environments: Vec<EnvironmentGroup>,
        options: Options,
    ) -> Result<Self, RefineError> {
        let context = Context::new(design)?;
        let (base_rows, groups) = candidate_groups(&context, rows, environments)?;
        Self::with_groups(
            design,
            &base_rows,
            options,
            groups,
            tf_merit::Workers::default(),
        )
    }
}

/// MF and OMF of a recipe at its present thicknesses on the supplied sampling grid.
pub fn score_in_environments(
    design: &Design,
    rows: &[Operand],
    environments: Vec<EnvironmentGroup>,
) -> Result<(f64, f64), RefineError> {
    let context = Context::new(design)?;
    let (base_rows, groups) = candidate_groups(&context, rows, environments)?;
    if let Some(groups) = groups {
        let point = context.thicknesses_nm();
        return Ok(groups.merits(&point));
    }
    let evaluation = evaluate_in(&context, &base_rows);
    Ok((
        calc_mf(&base_rows, &evaluation, false),
        calc_omf(&base_rows, &evaluation),
    ))
}
