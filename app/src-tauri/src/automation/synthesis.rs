use super::{CallResult, error, parse_design};
use serde_json::{Map, Value, json};
use std::sync::Arc;
use tf_design::{Design, Layer, Side};
use tf_materials::Catalogs;
use tf_merit::NeedleScanSpec;
use tf_synth::{Candidate, Place};

pub(crate) mod candidate_environment;
mod deep;
mod history;
pub(super) mod manual_groups;
mod run;
#[cfg(not(target_arch = "wasm32"))]
pub(super) use run::run;

fn options<'a>(
    name: &str,
    argument: Option<&'a Value>,
    known: &[&str],
) -> Result<Option<&'a Map<String, Value>>, Value> {
    let Some(argument) = argument.filter(|argument| !argument.is_null()) else {
        return Ok(None);
    };
    let values = argument
        .as_object()
        .ok_or_else(|| error(format!("{name}: options are an object")))?;
    if let Some(key) = values.keys().find(|key| !known.contains(&key.as_str())) {
        return Err(json!({
            "code": "unknownOption",
            "details": { "call": name, "option": key, "options": known },
            "message": format!("{name}: unknown option '{key}'; the options are {}", known.join(", ")),
        }));
    }
    Ok(Some(values))
}

fn needle_side(design: &Design, side: Option<&Value>) -> Result<(Side, &'static str), Value> {
    let mode = design.surface_mode();
    let parsed = match side {
        None if mode == "back_only" => (Side::Back, "back"),
        None => (Side::Front, "front"),
        Some(value) if value == "front" => (Side::Front, "front"),
        Some(value) if value == "back" => (Side::Back, "back"),
        _ => return Err(error("side must be 'front' or 'back'")),
    };
    if (mode == "back_only" && parsed.0 == Side::Front)
        || ((mode == "front_only" || mode == "symmetric") && parsed.0 == Side::Back)
    {
        return Err(error(format!(
            "The needle cannot be put on the {} of a {mode} design",
            parsed.1
        )));
    }
    Ok(parsed)
}

fn layers(design: &Design, side: Side) -> &[Layer] {
    match side {
        Side::Front => &design.front_layers,
        Side::Back => &design.back_layers,
    }
}

fn pool(design: &Design, given: Option<&Value>) -> Result<Vec<String>, Value> {
    let candidates = given
        .and_then(Value::as_array)
        .filter(|pool| !pool.is_empty())
        .ok_or_else(|| error("pool must be a nonempty list of material ids"))?;
    let mut result = Vec::with_capacity(candidates.len());
    for value in candidates {
        let id = value
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or_else(|| error("pool must contain material ids"))?;
        if result.iter().any(|previous| previous == id) {
            return Err(error(format!("pool contains '{id}' twice")));
        }
        design.material(id).map_err(|err| error(err.to_string()))?;
        result.push(id.to_owned());
    }
    Ok(result)
}

fn scan_rows(design: &Design, raw: &Value) -> Result<Vec<Value>, Value> {
    let unresolved = design.unresolved_materials();
    if !unresolved.is_empty() {
        return Err(error(format!(
            "Unresolved materials: {}",
            unresolved.join(", ")
        )));
    }
    let rows: Vec<_> = raw["meritOperands"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|row| {
            row["enabled"] != false && !matches!(row["type"].as_str(), Some("MNT" | "MXT" | "PPEF"))
        })
        .cloned()
        .collect();
    if rows.is_empty() {
        return Err(error(
            "The design has no merit row the scan scores; MNT, MXT and PPEF rows are not scored",
        ));
    }
    Ok(rows)
}

fn has_environments(raw: &Value) -> bool {
    raw["environments"]
        .as_array()
        .is_some_and(|environments| environments.len() > 1)
}

fn whole(value: &Value, lower: usize, upper: usize) -> Option<usize> {
    let number = value.as_f64()?;
    (number.fract() == 0.0 && number >= lower as f64 && number <= upper as f64)
        .then_some(number as usize)
}

fn profile(
    raw: &Value,
    design: &Design,
    opts: Option<&Map<String, Value>>,
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let given = |name| opts.and_then(|values| values.get(name));
    let (side, mode) = needle_side(design, given("side"))?;
    let step = given("step")
        .map_or(Some(0.5), Value::as_f64)
        .filter(|v| *v >= 0.05)
        .ok_or_else(|| error("needleProfile: step is a thickness in nm of 0.05 or more"))?;
    let inner = given("intraSamples")
        .map_or(Some(16), |v| whole(v, 2, 60))
        .ok_or_else(|| error("needleProfile: intraSamples is a whole number from 2 to 60"))?;
    let rows = scan_rows(design, raw)?;
    let pool = pool(design, given("pool"))?;
    let scan = if has_environments(raw) {
        let fractions: Vec<_> = (1..=inner).map(|i| i as f64 / (inner + 1) as f64).collect();
        let spec = NeedleScanSpec::for_design(design, side, &pool, &fractions, 0.0);
        let scan =
            manual_groups::Groups::read(raw, design, &rows, &pool, catalogs)?.scan(&spec, step)?;
        let candidates: Vec<_> = scan
            .candidates
            .into_iter()
            .map(|candidate| {
                let mut row =
                    json!({ "materialId": candidate.material, "grad": candidate.gradient });
                match candidate.site {
                    Place::Gap(pos) => row["pos"] = json!(pos),
                    Place::Inside { layer, fraction } => {
                        row["intra"] = json!(true);
                        row["layerK"] = json!(layer);
                        row["frac"] = json!(fraction);
                    }
                }
                row
            })
            .collect();
        json!({ "mf0": scan.merit, "candidates": candidates })
    } else {
        crate::analysis::evaluate(
            "needleProfile",
            json!({
                "design": raw, "operands": rows, "side": mode,
                "poolIds": pool, "deltaNm": step, "nIntra": inner,
            }),
            Some(Arc::clone(catalogs)),
        )
        .map_err(error)?
    };
    let layers = layers(design, side);
    let depth: Vec<_> = std::iter::once(0.0)
        .chain(layers.iter().scan(0.0, |sum, layer| {
            *sum += layer.thickness_nm();
            Some(*sum)
        }))
        .collect();
    let candidates: Vec<_> = scan["candidates"].as_array().into_iter().flatten().filter_map(|row| {
        let (kind, layer, position, fraction, distance) = if row["intra"] == true {
            let index = whole(&row["layerK"], 0, layers.len().checked_sub(1)?)?;
            let fraction = row["frac"].as_f64()?;
            let layer = if side == Side::Front { layers.len() - index } else { index + 1 };
            ("inside", json!(layer), Value::Null, json!(fraction), depth[index] + fraction * layers[index].thickness_nm())
        } else {
            let index = whole(&row["pos"], 0, layers.len())?;
            let position = if side == Side::Front { layers.len() - index } else { index };
            ("gap", Value::Null, json!(position), Value::Null, depth[index])
        };
        Some(json!({
            "material": row["materialId"], "kind": kind, "layer": layer,
            "position": position, "fraction": fraction, "depth": distance, "gradient": row["grad"],
        }))
    }).collect();
    let merit = if candidates.is_empty() {
        Value::Null
    } else {
        scan["mf0"].clone()
    };
    Ok(json!({ "mode": mode, "mf0": merit, "candidates": candidates }))
}

fn insert(
    raw: &Value,
    design: &Design,
    chosen: &Value,
    opts: Option<&Map<String, Value>>,
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let given = |name| opts.and_then(|values| values.get(name));
    let (side, mode) = needle_side(design, given("side"))?;
    let fields = [
        "material", "kind", "layer", "position", "fraction", "depth", "gradient",
    ];
    let candidate = chosen
        .as_object()
        .ok_or_else(|| error("insertNeedle: candidate must be an object"))?;
    if let Some(key) = candidate.keys().find(|key| !fields.contains(&key.as_str())) {
        return Err(error(format!(
            "insertNeedle: a candidate has no field '{key}'"
        )));
    }
    let material = chosen["material"]
        .as_str()
        .ok_or_else(|| error("insertNeedle: candidate has no material"))?;
    design
        .material(material)
        .map_err(|err| error(err.to_string()))?;
    let layers = layers(design, side);
    let count = layers.len();
    let (site, request, limit) = match chosen["kind"].as_str() {
        Some("gap") => {
            let position = whole(&chosen["position"], 0, count).ok_or_else(|| {
                error(format!(
                    "insertNeedle: candidate.position must be from 0 to {count}"
                ))
            })?;
            let index = if side == Side::Front {
                count - position
            } else {
                position
            };
            (
                Place::Gap(index),
                json!({ "materialId": material, "pos": index }),
                200.0,
            )
        }
        Some("inside") => {
            let layer = whole(&chosen["layer"], 1, count).ok_or_else(|| {
                error(format!(
                    "insertNeedle: candidate.layer must be from 1 to {count}"
                ))
            })?;
            let fraction = chosen["fraction"]
                .as_f64()
                .filter(|f| *f > 0.0 && *f < 1.0)
                .ok_or_else(|| error("insertNeedle: candidate.fraction must be between 0 and 1"))?;
            let index = if side == Side::Front {
                count - layer
            } else {
                layer - 1
            };
            (
                Place::Inside {
                    layer: index,
                    fraction,
                },
                json!({ "materialId": material, "intra": true, "layerK": index, "frac": fraction }),
                (layers[index].thickness_nm() - 1.0).max(2.0),
            )
        }
        _ => {
            return Err(error(
                "insertNeedle: candidate.kind must be 'gap' or 'inside'",
            ));
        }
    };
    let thickness = match given("thickness") {
        Some(value) => value
            .as_f64()
            .filter(|v| (1.0..=limit).contains(v))
            .ok_or_else(|| {
                error(format!(
                    "insertNeedle: thickness must be from 1 to {limit} nm"
                ))
            })?,
        None if has_environments(raw) => manual_groups::Groups::read(
            raw,
            design,
            &scan_rows(design, raw)?,
            &[material.to_owned()],
            catalogs,
        )?
        .start(side, site, limit),
        None => {
            let result = crate::analysis::evaluate(
                "needleStart",
                json!({
                    "design": raw, "operands": scan_rows(design, raw)?, "side": mode,
                    "candidate": request, "dMin": 1.0,
                }),
                Some(Arc::clone(catalogs)),
            )
            .map_err(error)?;
            result["dNew"].as_f64().unwrap_or(1.0).clamp(1.0, limit)
        }
    };
    let next = Candidate {
        side,
        material: material.into(),
        site,
        d_merit: 0.0,
        gradient: 0.0,
    }
    .insert(design, thickness);
    let mut output = raw.clone();
    if side == Side::Front {
        output["frontLayers"] = json!(next.front_layers);
    }
    if side == Side::Back || design.surface_mode() == "symmetric" {
        output["backLayers"] = json!(next.back_layers);
    }
    Ok(output)
}

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error(format!("{name}: design is required")))?;
    let design = parse_design(raw, catalogs)?;
    match name {
        "needleProfile" => profile(
            raw,
            &design,
            options(name, args.get(1), &["pool", "side", "step", "intraSamples"])?,
            catalogs,
        ),
        "insertNeedle" => insert(
            raw,
            &design,
            args.get(1).unwrap_or(&Value::Null),
            options(name, args.get(2), &["side", "thickness"])?,
            catalogs,
        ),
        _ => Err(error(format!("Unknown synthesis operation '{name}'"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    fn ar() -> Value {
        json!({
            "substrate": { "material": "builtin:BK7" },
            "surfaceMode": "front_only",
            "frontLayers": [{ "id": "host", "material": "builtin:MgF2", "thickness": 100 }],
            "backLayers": [],
            "meritOperands": [{
                "id": "r", "type": "RAV", "enabled": true,
                "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }],
        })
    }

    #[test]
    fn needle_profile_uses_editor_coordinates_and_inserts_the_selected_gap() {
        let catalogs = Arc::new(Catalogs::new());
        let original = ar();
        let profile = call(
            "needleProfile",
            &[
                original.clone(),
                json!({ "pool": ["builtin:TiO2"], "intraSamples": 3 }),
            ],
            &catalogs,
        )
        .unwrap();
        assert_eq!(profile["mode"], "front");
        assert!(profile["mf0"].is_number());
        let candidates = profile["candidates"].as_array().unwrap();
        let gap = candidates
            .iter()
            .find(|candidate| candidate["position"] == 0)
            .unwrap();
        assert_eq!(gap["kind"], "gap");
        assert_eq!(gap["depth"], 100.0);
        assert!(gap["layer"].is_null() && gap["fraction"].is_null());
        assert!(
            candidates
                .iter()
                .any(|candidate| candidate["layer"] == 1 && candidate["kind"] == "inside")
        );
        let inserted = call(
            "insertNeedle",
            &[original.clone(), gap.clone(), json!({ "thickness": 10 })],
            &catalogs,
        )
        .unwrap();
        assert_eq!(inserted["frontLayers"][0]["id"], "host");
        assert_eq!(inserted["frontLayers"][1]["material"], "builtin:TiO2");
        assert_eq!(inserted["frontLayers"][1]["thickness"], 10.0);
        assert_eq!(inserted["meritOperands"], original["meritOperands"]);
    }

    #[test]
    fn manual_needle_scores_a_cone_at_each_gap_and_inside_the_host() {
        let catalogs = Arc::new(Catalogs::new());
        let mut raw = ar();
        raw["cone"] = json!({
            "enabled": true, "halfAngleDeg": 8, "distribution": "uniform", "gridPoints": 4,
        });
        raw["meritOperands"][0] = json!({
            "id": "r", "type": "R", "enabled": true, "lambdaStart": 520,
            "aoi": 20, "pol": "avg", "target": 0, "weight": 1,
        });
        let result = call(
            "needleProfile",
            &[
                raw.clone(),
                json!({
                    "pool": ["builtin:MgF2", "builtin:TiO2"], "intraSamples": 3, "step": 0.5,
                }),
            ],
            &catalogs,
        )
        .unwrap();
        // The analytic needleProfile from JS 7c9762f on this design, with gradients per nm.
        let expected = [
            ("MgF2", "gap", 0.0, 0.00004033497039650322),
            ("TiO2", "gap", 0.0, 0.0002488425447650914),
            ("MgF2", "gap", 100.0, 0.00004033497039650321),
            ("TiO2", "gap", 100.0, -0.00041694416601520385),
            ("TiO2", "inside", 25.0, 0.0033655437059515085),
            ("TiO2", "inside", 50.0, 0.004468906436673445),
            ("TiO2", "inside", 75.0, 0.0028824272947750402),
        ];
        assert!((result["mf0"].as_f64().unwrap() - 0.01272888602089034).abs() < 2e-8);
        let candidates = result["candidates"].as_array().unwrap();
        assert_eq!(candidates.len(), expected.len());
        for (candidate, (material, kind, depth, gradient)) in candidates.iter().zip(expected) {
            assert_eq!(candidate["material"], format!("builtin:{material}"));
            assert_eq!(candidate["kind"], kind);
            assert_eq!(candidate["depth"], depth);
            let actual = candidate["gradient"].as_f64().unwrap();
            assert!(
                (actual - gradient).abs() < 1e-12,
                "{actual} vs {gradient} at {depth} nm"
            );
        }

        let inserted = call(
            "insertNeedle",
            &[raw.clone(), candidates[3].clone()],
            &catalogs,
        )
        .unwrap();
        let thickness = inserted["frontLayers"][1]["thickness"].as_f64().unwrap();
        // JS insertNeedle's golden-section result at the gap against the substrate.
        assert!((thickness - 1.5363281789934562).abs() < 1e-9, "{thickness}");
    }

    #[test]
    fn manual_needle_scores_and_starts_on_the_pinned_environment_fixture() {
        let catalogs = Arc::new(Catalogs::new());
        let raw = json!({
            "name": "Environments", "incidentMedium": "Air", "exitMedium": "Air",
            "substrate": { "material": "BK7", "thickness": 1 },
            "frontLayers": [
                { "id": "L0", "material": "TiO2", "thickness": 24 },
                { "id": "L1", "material": "SiO2", "thickness": 32 },
                { "id": "L2", "material": "TiO2", "thickness": 110 },
                { "id": "L3", "material": "SiO2", "thickness": 92 },
            ],
            "backLayers": [], "surfaceMode": "front_only", "mfEvalMode": "side",
            "referenceWavelength": 550,
            "environments": [
                { "id": "base" },
                { "id": "env2", "incidentMedium": "H2O", "substrate": { "material": "Al2O3" } },
                { "id": "env3", "thicknessFactors": { "TiO2": 0.9 }, "materialSwaps": { "SiO2": "MgF2" } },
                { "id": "off", "enabled": false, "substrate": { "material": "missing-material" } },
            ],
            "meritOperands": [
                { "id": "r480", "enabled": true, "type": "R", "lambdaStart": 480, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 },
                { "id": "r560", "enabled": true, "type": "R", "lambdaStart": 560, "aoi": 20, "pol": "avg", "target": 0, "weight": 2 },
                { "id": "r640", "enabled": true, "type": "R", "lambdaStart": 640, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 },
                { "id": "t520", "enabled": true, "type": "T", "lambdaStart": 520, "aoi": 0, "pol": "avg", "target": 0.99, "weight": 1, "env": "env2" },
                { "id": "math", "enabled": true, "type": "OPVA", "refId": "t520", "target": 1, "weight": 1 },
                { "id": "r600", "enabled": true, "type": "R", "lambdaStart": 600, "aoi": 0, "pol": "avg", "target": 0, "weight": 1, "env": "base" },
            ],
        });
        // environment_synthesis.mjs at JS 7c9762f, with three points inside each layer.
        let result = call(
            "needleProfile",
            &[
                raw.clone(),
                json!({ "pool": ["TiO2", "SiO2", "MgF2"], "intraSamples": 3 }),
            ],
            &catalogs,
        )
        .unwrap();
        assert!((result["mf0"].as_f64().unwrap() - 0.17086202483552237).abs() < 2e-8);
        let candidates = result["candidates"].as_array().unwrap();
        assert_eq!(candidates.len(), 39);
        for (index, slope) in [
            (0, 0.008959072759455426),
            (5, 0.00004042701230874531),
            (15, 0.00019522956280798283),
        ] {
            let actual = candidates[index]["gradient"].as_f64().unwrap();
            assert!(
                (actual - slope).abs() < 2e-8,
                "{actual} vs {slope} at candidate {index}"
            );
        }
        let best = candidates
            .iter()
            .min_by(|a, b| {
                a["gradient"]
                    .as_f64()
                    .unwrap()
                    .total_cmp(&b["gradient"].as_f64().unwrap())
            })
            .unwrap();
        assert_eq!(best["material"], "TiO2");
        assert_eq!(best["layer"], 1);
        assert_eq!(best["depth"], 212.0);
        assert!((best["gradient"].as_f64().unwrap() + 0.009511816770817583).abs() < 2e-8);
        let result = call("insertNeedle", &[raw.clone(), best.clone()], &catalogs).unwrap();
        let thickness = result["frontLayers"][4]["thickness"].as_f64().unwrap();
        assert!((thickness - 13.13579455461385).abs() < 1e-9, "{thickness}");
        assert_eq!(result["environments"], raw["environments"]);

        let mut cone = raw;
        cone["cone"] = json!({
            "enabled": true, "halfAngleDeg": 8, "distribution": "uniform", "gridPoints": 4,
        });
        let profile = call(
            "needleProfile",
            &[
                cone.clone(),
                json!({ "pool": ["TiO2", "SiO2", "MgF2"], "intraSamples": 3 }),
            ],
            &catalogs,
        )
        .unwrap();
        assert!((profile["mf0"].as_f64().unwrap() - 0.170798063555775).abs() < 2e-8);
        // Analytic gradients from the pinned JS profile, at gaps and inside layers.
        assert_eq!(profile["candidates"].as_array().unwrap().len(), 39);
        for (index, slope) in [
            (0, 0.008948934027138651),
            (5, 0.00003766068635632332),
            (15, 0.00019169695070559535),
            (35, -0.009498666089420611),
        ] {
            let actual = profile["candidates"][index]["gradient"].as_f64().unwrap();
            assert!(
                (actual - slope).abs() < 1e-12,
                "{actual} vs {slope} at cone candidate {index}"
            );
        }
        let result = call("insertNeedle", &[cone, best.clone()], &catalogs).unwrap();
        let thickness = result["frontLayers"][4]["thickness"].as_f64().unwrap();
        assert!((thickness - 13.13579455461385).abs() < 1e-9, "{thickness}");
    }

    #[test]
    fn synthesis_stopped_before_start_emits_nothing_and_leaves_the_design() {
        let catalogs = Arc::new(Catalogs::new());
        let raw = ar();
        let answer = run(
            &[
                raw.clone(),
                json!({ "method": "needle", "pool": ["builtin:TiO2"] }),
            ],
            &catalogs,
            &AtomicBool::new(true),
            |_, _| panic!("A stopped run emitted a hook"),
        )
        .unwrap();
        assert_eq!(answer["result"]["stopReason"], "stopped");
        assert_eq!(answer["result"]["completed"], false);
        assert_eq!(answer["design"], raw);
    }
}
