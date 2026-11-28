use std::collections::{HashMap, HashSet};
use tf_merit::{Kind, Operand};

fn dependents<'a>(rows: &'a [Operand], source: &'a str) -> HashSet<&'a str> {
    let mut removed = HashSet::from([source]);
    loop {
        let before = removed.len();
        for row in rows {
            if matches!(row.kind, Kind::Math(_) | Kind::PeakToPeak)
                && [&row.ref_id, &row.ref_id1, &row.ref_id2]
                    .into_iter()
                    .any(|id| removed.contains(id.as_deref().unwrap_or_default()))
            {
                removed.insert(row.id.as_str());
            }
        }
        if removed.len() == before {
            return removed;
        }
    }
}

fn specified_weight(row: &Operand) -> f64 {
    if row.weight.is_nan() { 0.0 } else { row.weight }
}

/// Synthesis fits each measured curve across its samples. Drop its PPEF requirement and rows
/// that read it, retaining their weight on the curve block. Pass the enabled rows of the
/// environments the run scores, before the method removes any of its thickness constraints.
pub fn without_ppef(rows: &[Operand]) -> Vec<Operand> {
    let mut removed = HashSet::new();
    let mut curve_weights: HashMap<&str, f64> = HashMap::new();
    for ppef in rows.iter().filter(|row| row.kind == Kind::PeakToPeak) {
        let discarded = dependents(rows, &ppef.id);
        if let Some(curve) = ppef.ref_id.as_deref() {
            let total = rows
                .iter()
                .filter(|row| discarded.contains(row.id.as_str()))
                .map(specified_weight)
                .sum::<f64>();
            let weight = curve_weights.entry(curve).or_insert(0.0);
            *weight = weight.max(total);
        }
        removed.extend(discarded);
    }
    rows.iter()
        .filter(|row| !removed.contains(row.id.as_str()))
        .cloned()
        .map(|mut row| {
            if let Some(&carried) = curve_weights.get(row.id.as_str())
                && carried > specified_weight(&row)
            {
                row.weight = carried;
            }
            row
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn measured_curve_takes_the_largest_discarded_requirement() {
        // withoutPPEF at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
        let raw = json!([
            {"id": "curve", "type": "MCURVE", "enabled": true, "weight": 0, "env": "wet"},
            {"id": "chain", "type": "OPVA", "refId": "limit", "enabled": true, "weight": 1.5},
            {"id": "limit", "type": "OPLT", "refId": "peak-a", "enabled": true, "weight": 3},
            {"id": "peak-a", "type": "PPEF", "refId": "curve", "enabled": true, "weight": 0},
            {"id": "peak-b", "type": "PPEF", "refId": "curve", "enabled": true, "weight": 5},
            {"id": "shared", "type": "DIFF", "refId1": "peak-a", "refId2": "peak-b", "enabled": true, "weight": 2},
            {"id": "strong-curve", "type": "MCURVE", "enabled": true, "weight": 10},
            {"id": "peak-strong", "type": "PPEF", "refId": "strong-curve", "enabled": true, "weight": 1},
            {"id": "bound", "type": "MNT", "enabled": true, "weight": 1},
        ]);
        let rows: Vec<_> = raw
            .as_array()
            .unwrap()
            .iter()
            .map(Operand::from_value)
            .collect();
        let clean = without_ppef(&rows);
        let retained: Vec<_> = clean
            .iter()
            .map(|row| (row.id.as_str(), row.weight))
            .collect();
        assert_eq!(
            retained,
            [("curve", 7.0), ("strong-curve", 10.0), ("bound", 1.0)]
        );
        assert_eq!(clean[0].environment_id.as_deref(), Some("wet"));
        assert_eq!(rows[0].weight, 0.0);
    }
}
