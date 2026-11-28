use serde_json::json;

use super::{
    Arc, CallResult, Catalogs, Design, Map, Side, Value, check, design_arg, mode, number, options,
    parse_design, refusal, truthy, wavelength, with_layers,
};

const CALL: &str = "cleanDesign";

pub(super) fn apply(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let mut raw = design_arg(args, CALL)?;
    let opts = options(
        args.get(1),
        CALL,
        &["minThickness", "mergeAdjacent", "side", "cleanBack"],
    )?;
    let minimum = number(
        CALL,
        "minThickness",
        opts.get("minThickness").or(Some(&Value::from(5))),
        |n| n >= 0.0,
        "a thickness in nm of 0 or more",
    )?;
    let passes = CleanPasses {
        minimum_nm: minimum,
        merge_adjacent: boolean(&opts, "mergeAdjacent")?.unwrap_or(true),
    };
    let cleaned = selected_sides(&raw, &opts)?;
    let before = counts(&raw);
    let design = parse_design(&raw, catalogs)?;
    let lambda = wavelength(&raw);
    let mut operations = Vec::new();
    for side in [Side::Front, Side::Back] {
        let layers = side.layers(&raw);
        let next = if cleaned.contains(&side) {
            clean_side(layers, side, &passes, &design, lambda, &mut operations)
        } else {
            layers.to_vec()
        };
        if side == Side::Front || mode(&raw) != "symmetric" {
            with_layers(&mut raw, side, next);
        }
    }
    let removed = operations
        .iter()
        .filter(|op| op["kind"] == "remove")
        .count();
    Ok(
        json!({ "layersAfter": counts(&raw), "layersBefore": before, "design": raw,
        "removed": removed, "merged": operations.len() - removed, "operations": operations }),
    )
}

fn counts(design: &Value) -> Value {
    json!({ "front": Side::Front.layers(design).len(), "back": Side::Back.layers(design).len() })
}

fn boolean(opts: &Map<String, Value>, key: &str) -> Result<Option<bool>, Value> {
    if let Some(value) = opts.get(key) {
        check(CALL, key, Some(value), value.is_boolean(), "true or false")?;
        return Ok(value.as_bool());
    }
    Ok(None)
}

fn selected_sides(design: &Value, opts: &Map<String, Value>) -> Result<&'static [Side], Value> {
    let chosen = opts.get("side");
    if let Some(value) = chosen {
        check(
            CALL,
            "side",
            Some(value),
            matches!(value.as_str(), Some("front" | "back" | "both")),
            "'front', 'back' or 'both'",
        )?;
    }
    let backward = boolean(opts, "cleanBack")?;
    if [Side::Front, Side::Back]
        .into_iter()
        .all(|side| side.layers(design).is_empty())
    {
        return Err(refusal(
            "noLayers",
            json!({ "call": CALL }),
            "cleanDesign: the design has no layers; add them with insertLayer or stackFromFormula",
        ));
    }
    let symmetric = mode(design) == "symmetric";
    let explicit = chosen.and_then(Side::parse);
    if chosen.is_some() {
        check(
            CALL,
            "cleanBack",
            opts.get("cleanBack"),
            backward.is_none(),
            "left out when side is given",
        )?;
        check(
            CALL,
            "side",
            chosen,
            !symmetric || explicit != Some(Side::Back),
            "'front' or 'both' on a symmetric design, whose back mirrors its front",
        )?;
        if let Some(side) = explicit.filter(|side| side.layers(design).is_empty()) {
            return Err(refusal(
                "emptySide",
                json!({ "call": CALL, "side": side.name() }),
                format!("cleanDesign: the {} has no layers", side.name()),
            ));
        }
    }
    Ok(match explicit {
        Some(Side::Back) => &[Side::Back],
        Some(Side::Front) => &[Side::Front],
        None if symmetric || backward == Some(false) => &[Side::Front],
        None => &[Side::Front, Side::Back],
    })
}

struct Row {
    original: usize,
    value: Value,
    index: Option<f64>,
}

impl Row {
    fn thickness(&self) -> f64 {
        self.value["thickness"].as_f64().unwrap_or(f64::NAN)
    }
    fn locked(&self) -> bool {
        truthy(&self.value["locked"])
    }
    fn add(&mut self, amount: f64) {
        self.value["thickness"] = json!(self.thickness() + amount)
    }
}

struct Report<'a> {
    side: Side,
    count: usize,
    operations: &'a mut Vec<Value>,
}

impl Report<'_> {
    fn record(&mut self, layer: &Row, merged_into: Option<usize>) {
        let number = |i| {
            if self.side == Side::Front {
                self.count - i
            } else {
                i + 1
            }
        };
        let mut op = json!({ "side": self.side.name(), "kind": if merged_into.is_some() { "merge" } else { "remove" },
            "number": number(layer.original), "mergedInto": merged_into.map(number) });
        for field in ["material", "thickness"] {
            if let Some(value) = layer.value.get(field) {
                op[field] = value.clone()
            }
        }
        self.operations.push(op);
    }
}

struct CleanPasses {
    minimum_nm: f64,
    merge_adjacent: bool,
}

fn clean_side(
    layers: &[Value],
    side: Side,
    passes: &CleanPasses,
    design: &Design,
    lambda: f64,
    operations: &mut Vec<Value>,
) -> Vec<Value> {
    let mut report = Report {
        side,
        count: layers.len(),
        operations,
    };
    let mut stage: Vec<_> = layers
        .iter()
        .cloned()
        .enumerate()
        .map(|(original, value)| {
            let index = design
                .material(value["material"].as_str().unwrap_or_default())
                .ok()
                .and_then(|m| {
                    let nk = m.nk(lambda);
                    (nk.n > nk.k && nk.n > 0.0).then_some(nk.n)
                });
            Row {
                original,
                value,
                index,
            }
        })
        .collect();
    for _ in 0..4 {
        if passes.merge_adjacent {
            stage = merge_pass(stage, &mut report)
        }
        if !remove_pass(&mut stage, passes.minimum_nm, &mut report) {
            break;
        }
    }
    if passes.merge_adjacent {
        stage = merge_pass(stage, &mut report)
    }
    stage.into_iter().map(|row| row.value).collect()
}

fn merge_pass(stage: Vec<Row>, report: &mut Report<'_>) -> Vec<Row> {
    let mut merged: Vec<Row> = Vec::with_capacity(stage.len());
    for row in stage {
        if let Some(previous) = merged.last_mut().filter(|previous| {
            !previous.locked()
                && !row.locked()
                && previous.value.get("material") == row.value.get("material")
        }) {
            report.record(&row, Some(previous.original));
            previous.add(row.thickness());
        } else {
            merged.push(row)
        }
    }
    merged
}

fn remove_pass(stage: &mut Vec<Row>, minimum: f64, report: &mut Report<'_>) -> bool {
    let before = stage.len();
    while let Some(at) = thinnest(stage, minimum) {
        let layer = &stage[at];
        report.record(layer, None);
        if let Some((to, add)) = receiver(stage, at) {
            stage[to].add(add)
        }
        stage.remove(at);
    }
    before != stage.len()
}

fn thinnest(stage: &[Row], minimum: f64) -> Option<usize> {
    stage
        .iter()
        .enumerate()
        .filter(|(_, row)| !row.locked() && row.thickness() < minimum)
        .min_by(|(_, l), (_, r)| {
            l.thickness()
                .partial_cmp(&r.thickness())
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(i, _)| i)
}

fn receiver(stage: &[Row], at: usize) -> Option<(usize, f64)> {
    let removed = &stage[at];
    let index = removed.index?;
    [at.checked_sub(1), Some(at + 1)]
        .into_iter()
        .flatten()
        .filter_map(|next| {
            let row = stage.get(next).filter(|row| !row.locked())?;
            let next_index = row.index?;
            Some((next, next_index, (next_index - index).abs()))
        })
        .min_by(|l, r| l.2.total_cmp(&r.2))
        .map(|(to, n, _)| (to, removed.thickness() * index / n))
}
