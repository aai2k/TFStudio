//! The two computations the Needle Manual window asks for: the needle function over a design and
//! the thickness a picked needle starts at. After the `needleProfile` and `needleStart` jobs of the
//! optimizer worker of the JavaScript app.

use crate::automation::ManualNeedleGroups;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::{Design, Side};
use tf_materials::Catalogs;
use tf_merit::{Context, NeedleScanSpec, Operand, with_fringe_sample_counts};
use tf_synth::{Candidate, Place, needle_profile, optimal_needle_thickness_within};

const NEEDLE_MAX_NM: f64 = 200.0;

/// What both operations read: the design, the rows scored on the grid the design's fringes need,
/// and the side a needle goes on, which the surface mode forces except for independent sides.
struct Setup<'a> {
    raw: Value,
    design: Design,
    source_rows: &'a [Value],
    rows: Vec<Operand>,
    side: Side,
}

impl Setup<'_> {
    fn groups(&self, pool: &[String]) -> Result<Option<ManualNeedleGroups>, String> {
        if !self.raw["environments"]
            .as_array()
            .is_some_and(|envs| envs.len() > 1)
        {
            return Ok(None);
        }
        let catalogs = self.design.catalogs.clone().unwrap_or_default();
        ManualNeedleGroups::read_typed(
            &self.raw,
            &self.design,
            &self.rows,
            self.source_rows,
            pool,
            &catalogs,
        )
        .map(Some)
        .map_err(group_error)
    }
}

fn group_error(error: Value) -> String {
    error["message"]
        .as_str()
        .map_or_else(|| error.to_string(), str::to_owned)
}

fn setup(payload: &Value, catalogs: Option<Arc<Catalogs>>) -> Result<Setup<'_>, String> {
    let mut raw = payload
        .get("design")
        .cloned()
        .ok_or("The payload has no design.")?;
    // The definitions of the pool's materials travel beside the design, which carries the ones it
    // uses; the design's own win where an id is in both.
    if let Some(extra) = payload.get("poolMaterials").and_then(Value::as_object) {
        let held = raw
            .as_object_mut()
            .ok_or("The design is not an object.")?
            .entry("materials")
            .or_insert_with(|| json!({}));
        if let Some(held) = held.as_object_mut() {
            for (id, record) in extra {
                held.entry(id.clone()).or_insert_with(|| record.clone());
            }
        }
    }
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let source_rows = payload
        .get("operands")
        .and_then(Value::as_array)
        .ok_or("The payload has no operands.")?;
    let rows: Vec<Operand> = source_rows.iter().map(Operand::from_value).collect();
    let context = Context::new(&design).map_err(|e| e.to_string())?;
    let rows = with_fringe_sample_counts(&rows, &context);
    let asked = payload.get("side").and_then(Value::as_str) == Some("back");
    let side = match design.surface_mode() {
        "back_only" => Side::Back,
        "both_independent" if asked => Side::Back,
        _ => Side::Front,
    };
    Ok(Setup {
        raw,
        design,
        source_rows,
        rows,
        side,
    })
}

fn side_name(side: Side) -> &'static str {
    match side {
        Side::Front => "front",
        Side::Back => "back",
    }
}

/// A candidate as the window reads it: the gap it goes into or, inside a layer, the layer and the
/// fraction of its thickness, with the predicted change of the optical merit and its slope.
fn candidate_json(candidate: &Candidate) -> Value {
    let number = |x: f64| if x.is_finite() { json!(x) } else { Value::Null };
    let mut out = json!({
        "materialId": candidate.material,
        "dMF": number(candidate.d_merit),
        "grad": number(candidate.gradient),
        "side": side_name(candidate.side),
        "pos": candidate.position(),
    });
    if let Place::Inside { layer, fraction } = candidate.site {
        out["intra"] = json!(true);
        out["layerK"] = json!(layer);
        out["frac"] = json!(fraction);
    }
    out
}

/// The needle function of the design on the side: every place and material of the pool, a layer
/// sampled at `nIntra` places inside.
pub(super) fn profile(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let setup = setup(&payload, catalogs)?;
    let Setup {
        design, rows, side, ..
    } = &setup;
    let pool: Vec<String> = payload
        .get("poolIds")
        .and_then(Value::as_array)
        .ok_or("The payload has no pool.")?
        .iter()
        .filter_map(|id| id.as_str().map(str::to_string))
        .collect();
    let delta_nm = payload
        .get("deltaNm")
        .and_then(Value::as_f64)
        .unwrap_or(0.5);
    let inner = payload.get("nIntra").and_then(Value::as_u64).unwrap_or(16) as usize;
    let scan = match setup.groups(&pool)? {
        Some(groups) => {
            let fractions: Vec<_> = (1..=inner).map(|i| i as f64 / (inner + 1) as f64).collect();
            let spec = NeedleScanSpec::for_design(design, *side, &pool, &fractions, 0.0);
            groups.scan(&spec, delta_nm).map_err(group_error)?
        }
        None => needle_profile(rows, design, *side, &pool, delta_nm, 0.0, inner)
            .map_err(|error| error.to_string())?,
    };
    Ok(json!({
        "mf0": if scan.merit.is_finite() { json!(scan.merit) } else { Value::Null },
        "candidates": scan.candidates.iter().map(candidate_json).collect::<Vec<_>>(),
    }))
}

/// The thickness a picked needle starts at, nm: where the optical merit is lowest between `dMin`
/// and a needle-scale bound, or `dMin` where no thickness beats it.
pub(super) fn start(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let setup = setup(&payload, catalogs)?;
    let picked = payload
        .get("candidate")
        .ok_or("The payload has no candidate.")?;
    let material = picked
        .get("materialId")
        .and_then(Value::as_str)
        .ok_or("The candidate has no material.")?
        .to_string();
    let site = if picked.get("intra").and_then(Value::as_bool) == Some(true) {
        Place::Inside {
            layer: picked
                .get("layerK")
                .and_then(Value::as_u64)
                .ok_or("The candidate has no layer.")? as usize,
            fraction: picked
                .get("frac")
                .and_then(Value::as_f64)
                .ok_or("The candidate has no fraction.")?,
        }
    } else {
        Place::Gap(
            picked
                .get("pos")
                .and_then(Value::as_f64)
                .ok_or("The candidate has no place.")? as usize,
        )
    };
    let d_min = payload.get("dMin").and_then(Value::as_f64).unwrap_or(1.0);
    let candidate = Candidate {
        side: setup.side,
        material,
        site,
        d_merit: 0.0,
        gradient: 0.0,
    };
    let max_nm = NEEDLE_MAX_NM.max(d_min);
    let thickness = match setup.groups(std::slice::from_ref(&candidate.material))? {
        Some(groups) => groups.start(setup.side, site, d_min, max_nm),
        None => {
            optimal_needle_thickness_within(&setup.rows, &setup.design, &candidate, d_min, max_nm)
        }
    };
    Ok(json!({ "dNew": if thickness >= d_min { thickness } else { d_min } }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_manual_profile_and_pick_use_the_rows_enabled_environment() {
        let mut ask = payload();
        ask["design"]["frontLayers"][0]["thickness"] = json!(77.0);
        ask["design"]["environments"] = json!([
            { "id": "base" },
            { "id": "wet", "incidentMedium": "H2O", "substrate": { "material": "Al2O3" } },
        ]);
        ask["operands"] = json!([{ "id": "r", "type": "R", "enabled": true, "env": "wet",
            "lambdaStart": 530, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 }]);
        ask["poolIds"] = json!(["builtin:TiO2"]);
        ask["nIntra"] = json!(3);

        // The same scan and pick in the JavaScript app at 7c9762f.
        for (incident, substrate, merit, gradient, thickness) in [
            (
                "H2O",
                "Al2O3",
                0.012713752700108973,
                -0.004357925963670047,
                4.52781056334524,
            ),
            (
                "Air",
                "BK7",
                0.015379489851601596,
                -0.001767901177802054,
                1.23985325329561,
            ),
        ] {
            ask["design"]["environments"][1]["incidentMedium"] = json!(incident);
            ask["design"]["environments"][1]["substrate"]["material"] = json!(substrate);
            let result = profile(ask.clone(), None).unwrap();
            assert!((result["mf0"].as_f64().unwrap() - merit).abs() < 1e-10);
            let best = result["candidates"]
                .as_array()
                .unwrap()
                .iter()
                .min_by(|a, b| {
                    a["grad"]
                        .as_f64()
                        .unwrap()
                        .total_cmp(&b["grad"].as_f64().unwrap())
                })
                .unwrap();
            assert!((best["grad"].as_f64().unwrap() - gradient).abs() < 1e-10);
            ask["candidate"] = best.clone();
            let picked = start(ask.clone(), None).unwrap();
            assert!((picked["dNew"].as_f64().unwrap() - thickness).abs() < 1e-10);
        }
    }

    #[test]
    fn a_cone_needle_preview_reports_both_designs_optical_merits() {
        let mut ask = payload();
        ask["design"]["cone"] = json!({ "enabled": true, "halfAngleDeg": 12 });
        let mut candidate = ask["design"].clone();
        candidate["frontLayers"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "id": "needle", "material": "builtin:TiO2", "thickness": 3.0 }));
        ask["candidateDesign"] = candidate;
        let pair = crate::analysis::evaluate("meritPair", ask.clone(), None).unwrap();
        for (arm, key) in [("before", "design"), ("after", "candidateDesign")] {
            let score = crate::analysis::evaluate(
                "meritDisplay",
                json!({
                    "design": ask[key], "operands": ask["operands"],
                }),
                None,
            )
            .unwrap();
            assert!(pair[arm]["omf"].is_number());
            assert_eq!(pair[arm]["omf"], score["omf"]);
        }
        assert_ne!(pair["before"]["omf"], pair["after"]["omf"]);
        ask["design"]["cone"]["enabled"] = json!(false);
        let collimated = crate::analysis::evaluate("meritPair", ask, None).unwrap();
        assert_ne!(pair["before"]["omf"], collimated["before"]["omf"]);
    }

    fn payload() -> Value {
        json!({
            "design": {
                "name": "AR", "substrate": { "material": "builtin:BK7" },
                "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }],
                "backLayers": [],
            },
            "operands": [{ "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450,
                           "lambdaEnd": 650, "aoi": 0, "pol": "avg", "target": 0, "weight": 1 }],
            "poolIds": ["builtin:MgF2", "builtin:TiO2"],
            "deltaNm": 0.5, "nIntra": 4, "side": "front", "dMin": 1.0,
        })
    }

    #[test]
    fn the_profile_holds_every_place_and_material_the_scan_tries() {
        let answer = profile(payload(), None).unwrap();
        let candidates = answer["candidates"].as_array().unwrap();
        // Two gaps with both materials, four places inside the layer with the other one.
        assert_eq!(candidates.len(), 2 * 2 + 4);
        let inside: Vec<&Value> = candidates
            .iter()
            .filter(|c| c["intra"] == json!(true))
            .collect();
        assert_eq!(inside.len(), 4);
        assert!(
            inside
                .iter()
                .all(|c| c["materialId"] == "builtin:TiO2" && c["layerK"] == 0)
        );
        assert!(candidates.iter().all(|c| c["grad"].is_number()));
        assert!(answer["mf0"].as_f64().unwrap() > 0.0);
    }

    #[test]
    fn a_picked_needle_starts_inside_the_range_the_search_covers() {
        let mut ask = payload();
        ask["candidate"] = json!({ "materialId": "builtin:TiO2", "pos": 0.5, "intra": true, "layerK": 0, "frac": 0.5 });
        let answer = start(ask, None).unwrap();
        let d = answer["dNew"].as_f64().unwrap();
        assert!((1.0..=60.0).contains(&d), "{d}");
        let mut gap = payload();
        gap["candidate"] = json!({ "materialId": "builtin:TiO2", "pos": 0 });
        assert!(start(gap, None).unwrap()["dNew"].as_f64().unwrap() >= 1.0);
        assert!(start(payload(), None).is_err());
    }
}
