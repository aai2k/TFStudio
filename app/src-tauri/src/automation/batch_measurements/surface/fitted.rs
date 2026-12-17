use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{Family, Point, SURFACE, Worksheet, error};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FitResult {
    position_id: String,
    family: Family,
    status: String,
    thickness_nm: Option<f64>,
    fit: Option<tf_nk::Fit>,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Constant {
    N,
    K,
}

fn fitted_value(result: &FitResult, constant: Option<(Constant, f64)>) -> Option<f64> {
    let Some((quantity, nm)) = constant else {
        return result.thickness_nm.filter(|_| result.status == "fitted");
    };
    // An opaque film can have a valid dispersion fit even when d was assumed.
    if !matches!(result.status.as_str(), "fitted" | "held" | "unresolved") {
        return None;
    }
    let fit = result.fit.as_ref()?;
    let [low, high] = fit.range_nm;
    if !(low..=high).contains(&nm) {
        return None;
    }
    if let tf_nk::FitModel::Components { n, k } = &fit.model {
        for component in [n, k] {
            if component.kind == tf_nk::ComponentKind::Sellmeier
                && component.terms? > component.coefficients.len().saturating_sub(1) / 2
            {
                return None;
            }
        }
    }
    let (n, k) = fit.nk(nm);
    if !n.is_finite() || !k.is_finite() {
        return None;
    }
    Some(match quantity {
        Constant::N => n,
        Constant::K => k,
    })
}

pub(super) fn fitted_samples(
    sheet: &Worksheet,
    family: Family,
    results: &[FitResult],
    constant: Option<(Constant, f64)>,
) -> Result<Vec<Point>, Value> {
    let mut values = HashMap::new();
    for result in results.iter().filter(|r| r.family == family) {
        if let Some(value) = fitted_value(result, constant)
            && values.insert(result.position_id.as_str(), value).is_some()
        {
            return Err(error(format!(
                "{SURFACE}: multiple fitted values for '{}'",
                result.position_id
            )));
        }
    }
    Ok(sheet
        .positions
        .iter()
        .filter_map(|row| {
            let [x, y] = row.xy?;
            let z = *values.get(row.id.as_str())?;
            Some(Point { x, y, z })
        })
        .collect())
}
