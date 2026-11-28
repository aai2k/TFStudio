use std::sync::Arc;

use serde_json::{Value, json};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{Kind, NeedleScanSpec, Operand};
use tf_refine::EnvironmentGroup;
use tf_synth::{CandidateMerit, NeedleEnvironments, Scan, Stop, SynthError};

use super::super::{environments, refine::environment_group, scoring};
use super::manual_groups::Groups;

struct CandidateInput {
    raw: Value,
    assignments: Vec<Value>,
    catalogs: Arc<Catalogs>,
}

impl CandidateInput {
    fn new(recipe: &Design, rows: &[Operand]) -> Result<Self, SynthError> {
        let raw = serde_json::to_value(recipe)
            .map_err(|error| SynthError::Settings(error.to_string()))?;
        let assignments = row_assignments(rows);
        let catalogs = recipe.catalogs.clone().unwrap_or_default();
        Ok(Self {
            raw,
            assignments,
            catalogs,
        })
    }
}

fn row_assignments(rows: &[Operand]) -> Vec<Value> {
    rows.iter()
        .map(|row| {
            json!({
                "id": row.id,
                "type": row.type_code,
                "env": row.environment_id,
                "refId": row.ref_id,
                "refId1": row.ref_id1,
                "refId2": row.ref_id2,
                "measuredCurveBlockId": row.measured_curve_block_id,
            })
        })
        .collect()
}

pub(crate) fn synthesis_rows(recipe: &Design, rows: Vec<Operand>) -> Vec<Operand> {
    let rows: Vec<_> = rows.into_iter().filter(|row| row.enabled).collect();
    if !rows.iter().any(|row| row.kind == Kind::PeakToPeak) {
        return rows;
    }
    let raw = json!({"environments": recipe.other.get("environments")});
    let envs = environments::entries(&raw);
    let assigned = scoring::merit_group_rows(&row_assignments(&rows), envs);
    let mut selected = vec![false; rows.len()];
    for (env, group) in envs.iter().zip(assigned) {
        if environments::is_enabled(env) {
            for index in group {
                selected[index] = true;
            }
        }
    }
    let active: Vec<_> = rows
        .into_iter()
        .zip(selected)
        .filter_map(|(row, selected)| selected.then_some(row))
        .collect();
    tf_synth::without_ppef(&active)
}

pub(crate) fn synthesis_environments(recipe: &Design) -> Option<NeedleEnvironments<'static>> {
    let envs = recipe.other.get("environments")?.as_array()?;
    match envs.as_slice() {
        [] => return None,
        [base] if base["id"] == "base" && environments::is_enabled(base) => return None,
        _ => {}
    }
    Some(NeedleEnvironments {
        merit: CandidateMerit::new(&candidate_environments),
        profile: &candidate_needle_profile,
    })
}

pub(crate) fn candidate_environments(
    recipe: &Design,
    rows: &[Operand],
) -> Result<Vec<EnvironmentGroup>, SynthError> {
    let input = CandidateInput::new(recipe, rows)?;
    let envs = environments::entries(&input.raw);
    let assigned = scoring::merit_group_rows(&input.assignments, envs);
    envs.iter()
        .zip(assigned)
        .filter(|(env, selected)| {
            environments::is_enabled(env)
                && selected.iter().any(|&index| {
                    let row = &rows[index];
                    row.enabled && !matches!(row.kind, Kind::Blank | Kind::Dmfs)
                })
        })
        .map(|(env, selected)| {
            environment_group(
                &input.raw,
                env,
                recipe,
                selected,
                "synthesize",
                &input.catalogs,
            )
            .map_err(failure)
        })
        .collect()
}

fn candidate_needle_profile(
    recipe: &Design,
    rows: &[Operand],
    spec: &NeedleScanSpec,
    step: f64,
    stop: Stop<'_>,
) -> Result<Scan, SynthError> {
    if stop.requested() {
        return Err(SynthError::Stopped);
    }
    let input = CandidateInput::new(recipe, rows)?;
    let grouped = Groups::read_typed(
        &input.raw,
        recipe,
        rows,
        &input.assignments,
        &spec.candidates,
        &input.catalogs,
    )
    .map_err(failure)?;
    grouped
        .scan_cancellable(spec, step, stop)
        .map_err(failure)?
        .ok_or(SynthError::Stopped)
}

fn failure(error: Value) -> SynthError {
    SynthError::Settings(
        error["message"]
            .as_str()
            .map_or_else(|| error.to_string(), str::to_owned),
    )
}
