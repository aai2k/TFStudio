//! What the Merit Function Editor and the Refinement window show of a merit function: each
//! row's value, why it has none, its band level and its share of the merit, and the MF and OMF.
//! After `meritDisplay.js` (`evaluateForDisplay`) of the JavaScript app. These types cross into
//! TypeScript: `npm run types` writes their definitions to `app/src/backend/types/`.

use crate::automation::{evaluate_groups, grouped_merits};
use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{
    Context, Evaluation, Operand, calc_mf, calc_omf, contributions, evaluate_in,
    with_fringe_sample_counts,
};
use ts_rs::TS;

/// The rows to read and the design to read them on.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MeritRequest {
    /// The design as the interface holds it, in the shape of a design file.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The rows to read, as the design file holds them, when they are not the design's own: the
    /// interface sends rows it has set to their default steps or edited and not yet stored.
    #[ts(type = "unknown")]
    pub operands: Option<Value>,
    /// Whether band rows are sampled for the design's fringes, the grid a run launched from the
    /// design uses, so the table shows each band's true value.
    pub fringes: bool,
}

/// One row as the table shows it. The lists are aligned with the rows asked for.
#[derive(Debug, Clone, Default, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MeritRowView {
    /// The row's value in its own unit, none for a comment, a disabled row or a row that cannot
    /// be scored.
    pub value: Option<f64>,
    /// Why a row that should have a value has none.
    pub error: Option<String>,
    /// For a delay flatness row, the mean delay it achieves across its band, in the unit of its
    /// target.
    pub band_level: Option<f64>,
    /// For a hue row of colour, the chroma beside the hue.
    pub chroma: Option<f64>,
    /// For a worst-case row, the wavelength where it found its extremum, nm.
    pub extremum_nm: Option<f64>,
    /// The row's share of the squared merit, as a fraction of 1.
    pub share: Option<f64>,
}

/// The merit function of a design as its table shows it. A merit is none where a row could not
/// be scored.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MeritView {
    pub rows: Vec<MeritRowView>,
    pub mf: Option<f64>,
    pub omf: Option<f64>,
}

fn finite(value: f64) -> Option<f64> {
    value.is_finite().then_some(value)
}

impl MeritRequest {
    /// The design of the request, read as a design file is, resolving the materials its ids name
    /// against `catalogs` as well.
    pub fn design(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        Ok(design)
    }

    /// The rows asked for: the ones sent, or the design's own.
    fn rows<'a>(&'a self, design: &'a Design) -> &'a [Value] {
        self.operands
            .as_ref()
            .or_else(|| design.other.get("meritOperands"))
            .and_then(Value::as_array)
            .map_or(&[], Vec::as_slice)
    }
}

impl MeritView {
    /// The rows of the request read on `design`. Band rows are sampled for the design's fringes
    /// when the request says so, as `evaluateForDisplay` does.
    pub fn compute(design: &Design, request: &MeritRequest) -> Result<MeritView, AppError> {
        Self::read(design, request, false).map(|(view, _)| view)
    }

    pub(crate) fn display(design: &Design, request: &MeritRequest) -> Result<Value, AppError> {
        let (view, groups) = Self::read(design, request, true)?;
        let mut answer = view.display_fields();
        if let Some(groups) = groups {
            answer["environments"] = json!(groups);
        }
        Ok(answer)
    }

    fn read(
        design: &Design,
        request: &MeritRequest,
        include_groups: bool,
    ) -> Result<(Self, Option<Vec<Value>>), AppError> {
        let context = Context::new(design)?;
        let source_rows = request.rows(design);
        let rows: Vec<_> = source_rows.iter().map(Operand::from_value).collect();
        let rows = if request.fringes {
            with_fringe_sample_counts(&rows, &context)
        } else {
            rows
        };
        if request.design["environments"]
            .as_array()
            .is_some_and(|envs| envs.len() > 1)
        {
            return Ok(Self::grouped(
                design,
                &request.design,
                source_rows,
                &rows,
                include_groups,
            ));
        }
        let evaluation = evaluate_in(&context, &rows);
        let scored = !evaluation.has_errors();
        Ok((
            Self {
                rows: Self::row_views(&rows, &evaluation),
                mf: scored
                    .then(|| calc_mf(&rows, &evaluation, false))
                    .and_then(finite),
                omf: scored
                    .then(|| calc_omf(&rows, &evaluation))
                    .and_then(finite),
            },
            None,
        ))
    }

    fn row_views(rows: &[Operand], evaluation: &Evaluation) -> Vec<MeritRowView> {
        let shares = contributions(rows, evaluation, false);
        (0..rows.len())
            .map(|i| MeritRowView {
                value: evaluation.values[i],
                error: evaluation.errors[i].as_ref().map(ToString::to_string),
                band_level: evaluation.band_levels[i],
                chroma: evaluation.chromas[i],
                extremum_nm: evaluation.extremum_lambdas_nm[i],
                share: shares[i],
            })
            .collect()
    }

    fn display_fields(&self) -> Value {
        json!({
            "computed": self.rows.iter().map(|row| row.value).collect::<Vec<_>>(),
            "errors": self.rows.iter().map(|row| &row.error).collect::<Vec<_>>(),
            "bandLevels": self.rows.iter().map(|row| row.band_level).collect::<Vec<_>>(),
            "chromas": self.rows.iter().map(|row| row.chroma).collect::<Vec<_>>(),
            "shares": self.rows.iter().map(|row| row.share).collect::<Vec<_>>(),
            "mf": self.mf,
            "omf": self.omf,
        })
    }

    fn grouped(
        design: &Design,
        raw: &Value,
        source_rows: &[Value],
        rows: &[Operand],
        include_groups: bool,
    ) -> (Self, Option<Vec<Value>>) {
        let catalogs = design
            .catalogs
            .clone()
            .unwrap_or_else(|| Arc::new(Catalogs::new()));
        let groups = evaluate_groups(raw, source_rows, rows, &catalogs);
        let (mf, omf) = grouped_merits(&groups);
        let (mf, omf) = (mf.and_then(finite), omf.and_then(finite));
        let sum_squares: f64 = groups
            .iter()
            .filter(|group| group.scored)
            .filter_map(|group| group.merits.0)
            .map(|value| value * value)
            .sum();
        let mut view = Self {
            rows: vec![MeritRowView::default(); rows.len()],
            mf,
            omf,
        };
        let mut seen = vec![false; rows.len()];
        let mut displays = include_groups.then(Vec::new);
        for group in groups {
            let (mf, omf) = group.merits;
            let group_rows = group.evaluation.as_ref().map_or_else(
                |_| vec![MeritRowView::default(); rows.len()],
                |(rows, evaluation)| Self::row_views(rows, evaluation),
            );
            let part = (group.scored && view.mf.is_some()).then(|| {
                if sum_squares > 0.0 {
                    mf.unwrap_or(0.0).powi(2) / sum_squares
                } else {
                    0.0
                }
            });
            for &index in &group.selected {
                let row = &group_rows[index];
                let shown = &mut view.rows[index];
                if !seen[index] {
                    *shown = MeritRowView {
                        share: None,
                        ..row.clone()
                    };
                    seen[index] = true;
                } else if shown.error.is_none() {
                    shown.error.clone_from(&row.error);
                }
                if let Some((share, part)) = row.share.zip(part) {
                    *shown.share.get_or_insert(0.0) += share * part;
                }
            }
            if let Some(displays) = &mut displays {
                let mut display = Self {
                    rows: group_rows,
                    mf,
                    omf,
                }
                .display_fields();
                display["id"] = group.env["id"].clone();
                display["rows"] = json!(group.selected);
                display["scored"] = json!(group.scored);
                display["optical"] = json!(group.optical);
                displays.push(display);
            }
        }
        (view, displays)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_design::Layer;

    fn design() -> Design {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([
                { "id": "band", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                  "aoi": 0, "pol": "avg", "target": 0, "weight": 1 },
                { "id": "worst", "type": "RMX", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                  "aoi": 0, "pol": "avg", "target": 0.02, "weight": 1 },
                { "id": "off", "type": "T", "enabled": false, "lambdaStart": 550, "aoi": 0,
                  "pol": "avg", "target": 1, "weight": 1 }
            ]),
        );
        design
    }

    fn request(design: &Design, operands: Option<Value>) -> MeritRequest {
        MeritRequest {
            design: serde_json::to_value(design).unwrap(),
            operands,
            fringes: true,
        }
    }

    #[test]
    fn the_rows_of_a_design_have_values_shares_and_a_merit() {
        let design = design();
        let view = MeritView::compute(&design, &request(&design, None)).unwrap();
        assert_eq!(view.rows.len(), 3);
        let band = view.rows[0].value.unwrap();
        assert!((0.0..0.05).contains(&band), "{band}");
        assert!(view.rows[1].extremum_nm.is_some());
        assert!(view.rows[2].value.is_none() && view.rows[2].error.is_none());
        let shares: f64 = view.rows.iter().filter_map(|r| r.share).sum();
        assert!((shares - 1.0).abs() < 1e-12, "{shares}");
        assert!(view.mf.unwrap() > 0.0 && view.omf.unwrap() > 0.0);
    }

    #[test]
    fn rows_sent_with_the_request_replace_the_designs() {
        let design = design();
        let sent = json!([{ "id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "aoi": 0,
                            "pol": "avg", "target": 1, "weight": 1 }]);
        let view = MeritView::compute(&design, &request(&design, Some(sent))).unwrap();
        assert_eq!(view.rows.len(), 1);
        assert!(view.rows[0].value.unwrap() > 0.9);
    }

    #[test]
    fn a_row_that_cannot_be_scored_says_why_and_leaves_no_merit() {
        let design = design();
        let sent = json!([{ "id": "x", "type": "PSI", "enabled": true, "weight": 1 }]);
        let view = MeritView::compute(&design, &request(&design, Some(sent))).unwrap();
        assert!(view.rows[0].value.is_none());
        assert!(view.rows[0].error.as_deref().is_some_and(|e| !e.is_empty()));
        assert!(view.mf.is_none() && view.omf.is_none());
    }

    #[test]
    fn a_design_without_rows_has_a_zero_merit() {
        let design = Design::new("bare");
        let view = MeritView::compute(&design, &request(&design, None)).unwrap();
        assert!(view.rows.is_empty());
        assert_eq!(view.mf, Some(0.0));
    }
}
