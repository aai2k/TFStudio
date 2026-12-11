//! Material and coating-limit reports shared by the analysis windows and the headless API.

mod front_coating;

use super::{CallResult, Design, MAX_POINTS, Options, error, positive, valid_angle};
use num_complex::Complex64;
use serde::Serialize;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_materials::{Catalogs, Material, range_exceeds};
use tf_optics::{ArLimitSettings, wavelength_grid_up_to};

pub(crate) fn window(
    operation: &str,
    mut options: Value,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Value, String> {
    let design = options
        .as_object_mut()
        .and_then(|fields| fields.remove("design"));
    let result = if operation == "tiltedAdmittances" {
        tilted_admittances(&options, design.as_ref(), catalogs)
    } else {
        antireflection_limit(&options, design.as_ref(), catalogs)
    };
    result.map_err(|reason| reason["message"].as_str().unwrap_or_default().to_owned())
}

pub(crate) fn antireflection_limit(
    raw: &Value,
    raw_design: Option<&Value>,
    catalogs: Option<Arc<Catalogs>>,
) -> CallResult {
    let options = Options::new(
        "antireflectionLimit",
        raw,
        &["from", "to", "n0", "ns", "nL", "nH", "b", "clusters"],
    )?;
    let [from_nm, to_nm] = options.band("from", "to", [400.0, 700.0])?;
    let index =
        |field, default| options.number(field, default, "a positive refractive index", positive);
    let settings = ArLimitSettings {
        from_nm,
        to_nm,
        n0: index("n0", 1.0)?,
        ns: index("ns", 1.52)?,
        n_low: index("nL", 1.45)?,
        n_high: index("nH", 2.35)?,
        b: options.number("b", 3.0, "a calibration factor of at least one", |x| {
            x >= 1.0
        })?,
        clusters: options.number("clusters", 10.0, "a positive whole number", |x| {
            x >= 1.0 && x.fract() == 0.0
        })? as usize,
    };
    let estimate = tf_optics::antireflection_limit(&settings).map_err(error)?;
    let current_design = read_design(raw_design, catalogs)?
        .and_then(|design| front_coating::comparison(design, &settings));
    let rows: Vec<_> = estimate
        .rows
        .iter()
        .map(|row| {
            json!({
                "cluster": row.cluster,
                "opticalThicknessNm": row.optical_thickness_nm,
                "amotchkinaPercent": row.amotchkina_percent,
                "willeyPercent": row.willey_percent,
                "willeyExtrapolated": row.willey_extrapolated,
            })
        })
        .collect();
    Ok(json!({
        "rInfinityPercent": estimate.limit_percent,
        "willeyExtrapolated": estimate.willey_extrapolated,
        "currentDesign": current_design,
        "rows": rows,
    }))
}

fn read_design(
    raw: Option<&Value>,
    catalogs: Option<Arc<Catalogs>>,
) -> Result<Option<Design>, Value> {
    let Some(raw) = raw.filter(|design| !design.is_null()) else {
        return Ok(None);
    };
    let mut design = Design::from_json(&raw.to_string()).map_err(|err| error(err.to_string()))?;
    design.catalogs = catalogs;
    Ok(Some(design))
}

fn material_ids<'a>(options: &Options<'a>) -> Result<Vec<&'a str>, Value> {
    let Some(value) = options.raw.get("materials") else {
        return Ok(vec!["builtin:SiO2"]);
    };
    let invalid = || options.bad("materials", "a nonempty list of material IDs");
    value
        .as_array()
        .filter(|ids| !ids.is_empty())
        .ok_or_else(invalid)?
        .iter()
        .map(|id| id.as_str().filter(|id| !id.is_empty()).ok_or_else(invalid))
        .collect()
}

#[derive(Default, Serialize)]
struct ComplexSeries {
    re: Vec<Option<f64>>,
    im: Vec<Option<f64>>,
}

impl ComplexSeries {
    fn push(&mut self, value: Option<Complex64>) {
        self.re.push(value.map(|z| z.re));
        self.im.push(value.map(|z| z.im));
    }
}

struct Incidence {
    index: Vec<Complex64>,
    range_nm: Option<[f64; 2]>,
    angle: f64,
    modified: bool,
}

impl Incidence {
    fn series(&self, id: &str, material: &Material, grid: &[f64]) -> Value {
        let ranges = [self.range_nm, material.range_nm()];
        let mut s = ComplexSeries::default();
        let mut p = ComplexSeries::default();
        let mut outside = Vec::with_capacity(grid.len());
        for (&nm, &incident) in grid.iter().zip(&self.index) {
            let index = material.nk(nm).complex();
            // A dispersion formula with no valid index leaves a gap at this wavelength.
            // At the critical angle s still has a finite value.
            let sample =
                tf_optics::tilted_admittances(incident, index, self.angle, self.modified).ok();
            s.push(sample.map(|(s, _)| s));
            p.push(sample.and_then(|(_, p)| p));
            outside.push(
                ranges
                    .iter()
                    .flatten()
                    .any(|&range| range_exceeds(range, [nm, nm])),
            );
        }
        let name = if material.name().is_empty() {
            id
        } else {
            material.name()
        };
        json!({ "id": id, "name": name, "s": s, "p": p, "outside": outside })
    }
}

pub(crate) fn tilted_admittances(
    raw: &Value,
    raw_design: Option<&Value>,
    catalogs: Option<Arc<Catalogs>>,
) -> CallResult {
    let options = Options::new(
        "tiltedAdmittances",
        raw,
        &[
            "materials",
            "incidentMedium",
            "angle",
            "normalization",
            "from",
            "to",
            "step",
        ],
    )?;
    let ids = material_ids(&options)?;
    let [from, to] = options.band("from", "to", [400.0, 700.0])?;
    let step = options.number("step", 5.0, "a wavelength step in nm above 0", positive)?;
    let grid = wavelength_grid_up_to(from, to, step.min(to - from), MAX_POINTS / ids.len()).map_err(|_| {
        error(format!("tiltedAdmittances: more than {MAX_POINTS} wavelength and material pairs; use a larger step or fewer materials"))
    })?;
    if grid[0] <= 0.0
        || !grid.last().is_some_and(|nm| nm.is_finite())
        || grid.windows(2).any(|pair| pair[0] >= pair[1])
    {
        return Err(error(
            "tiltedAdmittances: the requested wavelengths must be distinct, positive, and finite on the spectral grid",
        ));
    }
    let design = read_design(raw_design, catalogs.clone())?.unwrap_or_else(|| {
        let mut design = Design::new("");
        design.catalogs = catalogs;
        design
    });
    let resolve = |id: &str| design.material(id).map_err(|err| error(err.to_string()));
    let incident_id = match raw.get("incidentMedium") {
        Some(value) => value
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or_else(|| options.bad("incidentMedium", "a material ID"))?,
        None => "builtin:Air",
    };
    let incident = resolve(incident_id)?;
    let incidence = Incidence {
        angle: options.number(
            "angle",
            45.0,
            "an angle in degrees, 0 <= angle < 90",
            valid_angle,
        )?,
        modified: options.choice(
            "normalization",
            "ordinary",
            &["ordinary", "modified"],
            "'ordinary' or 'modified'",
        )? == "modified",
        index: incident.index_grid(&grid),
        range_nm: incident.range_nm(),
    };
    let mut series = Vec::with_capacity(ids.len());
    for id in ids {
        series.push(incidence.series(id, resolve(id)?.as_ref(), &grid));
    }
    Ok(json!({ "wavelength": grid, "series": series }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{analysis::evaluate, automation::optical_reports::call};

    #[test]
    fn both_entry_points_return_the_same_ar_estimate_without_a_design() {
        let options = json!({"from": 400, "to": 1200, "clusters": 2});
        let catalogs = Arc::new(Catalogs::new());
        let api = call(
            "antireflectionLimit",
            std::slice::from_ref(&options),
            &catalogs,
        )
        .unwrap();
        let ui = evaluate("antireflectionLimit", options, None).unwrap();
        assert_eq!(api, ui);
        assert_eq!(ui["currentDesign"], Value::Null);
        assert_eq!(ui["rows"].as_array().unwrap().len(), 2);
        assert!((ui["rInfinityPercent"].as_f64().unwrap() - 0.5095).abs() < 5e-5);
        let first = &ui["rows"][0];
        assert!((first["opticalThicknessNm"].as_f64().unwrap() - 691.3349).abs() < 5e-5);
        assert!((first["amotchkinaPercent"].as_f64().unwrap() - 1.5286).abs() < 5e-5);
        assert!((first["willeyPercent"].as_f64().unwrap() - 1.1762).abs() < 5e-5);
        assert!(first["willeyExtrapolated"].is_boolean());
    }

    fn coated() -> Value {
        let constant = |n: f64| json!({"formulaNum":102, "coefficients":[n]});
        json!({
            "materials": {"glass":constant(1.52), "L":constant(1.45), "H":constant(2.35)},
            "incidentMedium":"Air", "substrate":{"material":"glass"},
            "frontLayers":[{"material":"H","thickness":100},{"material":"L","thickness":100}],
            "backLayers":[{"material":"unavailable:back","thickness":250}],
            "exitMedium":"unavailable:exit", "surfaceMode":"both_independent","mfEvalMode":"total",
            "cone":{"enabled":true, "halfAngle":45},
        })
    }

    #[test]
    fn design_marker_integrates_only_the_front_coating_at_normal_incidence() {
        let design = coated();
        let api = call(
            "antireflectionLimit",
            &[Value::Null, design.clone()],
            &Arc::new(Catalogs::new()),
        )
        .unwrap();
        let ui = evaluate("antireflectionLimit", json!({"design":design}), None).unwrap();
        assert_eq!(api, ui);
        let marker = &api["currentDesign"];
        assert_eq!(marker["opticalThicknessNm"], 380.0);
        // Independent normal-incidence Fresnel recursion and trapezoidal integration
        // for H(100 nm)/L(100 nm), using the standard RAV grid of 151 wavelengths.
        assert!((marker["reflectancePercent"].as_f64().unwrap() - 14.33204075056).abs() < 1e-8);
    }

    #[test]
    fn equivalent_constant_catalog_formulas_give_the_same_design_marker() {
        for material in [
            json!({"formulaNum":102, "coefficients":[1.45]}),
            json!({"formulaNum":205, "coefficients":[1.45]}),
            json!({"formulaNum":205, "coefficients":[1.4, 0.05, 0, 0, -2]}),
            json!({"formulaNum":207, "coefficients":[1.45, 0, 0, 0, 0, 0]}),
            json!({"formulaNum":104, "coefficients":[1.45, 0, 0.55]}),
            json!({"formulaNum":2, "coefficients":[1.1025, 0]}),
        ] {
            let mut design = coated();
            design["materials"]["L"] = material;
            let result = evaluate("antireflectionLimit", json!({"design":design}), None).unwrap();
            let point = &result["currentDesign"];
            assert!((point["opticalThicknessNm"].as_f64().unwrap() - 380.0).abs() < 1e-10);
            assert!((point["reflectancePercent"].as_f64().unwrap() - 14.33204075056).abs() < 1e-8);
        }
    }

    #[test]
    fn mismatched_or_dispersive_films_do_not_receive_a_design_marker() {
        for material in [
            json!({"formulaNum":102,"coefficients":[1.52]}),
            json!({"formulaNum":102,"coefficients":[1.45,0.001]}),
            json!({"formulaNum":205,"coefficients":[1.45,0.001,-2]}),
            json!({"formulaNum":104,"coefficients":[1.45,0.001,0.55]}),
            json!({"formulaNum":-1,"tabData":[[400,1.45,0],[520,1.45,0.1],[700,1.45,0]]}),
            json!({"formulaNum":-1,"tabData":[[450,1.45,0],[700,1.45,0]]}),
            json!({"formulaNum":102,"coefficients":[1.45],"group":"Herpin"}),
        ] {
            let mut design = coated();
            design["materials"]["L"] = material;
            let answer = evaluate("antireflectionLimit", json!({"design":design}), None).unwrap();
            assert_eq!(answer["currentDesign"], Value::Null);
        }
    }

    #[test]
    fn catalog_and_embedded_materials_keep_the_display_sign_and_range_flags() {
        let mut options = json!({
            "materials": ["local:Film", "builtin:Air"],
            "from": 500, "to": 603, "step": 100, "angle": 0,
        });
        let design = json!({
            "substrate": {"material":"Air"}, "frontLayers": [], "backLayers": [],
            "materials": {"local:Film": {
                "id":"local:Film", "name":"Test film", "formulaNum":-1, "tabData":[[500, 2, 0.4],[600, 2, 0.4]],
            }},
        });
        let api = call(
            "tiltedAdmittances",
            &[options.clone(), design.clone()],
            &Arc::new(Catalogs::new()),
        )
        .unwrap();
        options["design"] = design;
        let ui = evaluate("tiltedAdmittances", options, None).unwrap();
        assert_eq!(ui, api);
        assert_eq!(ui["wavelength"], json!([500.0, 600.0, 603.0]));
        let film = &ui["series"][0];
        assert_eq!(film["id"], "local:Film");
        assert_eq!(film["name"], "Test film");
        for pol in ["s", "p"] {
            for (part, expected) in [("re", 2.0), ("im", -0.4)] {
                let values = film[pol][part].as_array().unwrap();
                assert_eq!(values.len(), 3);
                assert!(
                    values
                        .iter()
                        .all(|v| (v.as_f64().unwrap() - expected).abs() < 1e-12)
                );
            }
        }
        assert_eq!(film["outside"], json!([false, false, true]));
        assert_eq!(ui["series"][1]["s"]["re"], json!([1.0, 1.0, 1.0]));
    }

    #[test]
    fn default_angle_and_the_critical_pole_remain_distinct_in_the_response() {
        let both_air = json!({"materials":["Air"],"from":500,"to":501});
        let answer = evaluate("tiltedAdmittances", both_air.clone(), None).unwrap();
        let s = answer["series"][0]["s"]["re"][0].as_f64().unwrap();
        assert!((s - std::f64::consts::FRAC_1_SQRT_2).abs() < 1e-14);
        let mut critical = both_air;
        critical["design"] = coated();
        critical["incidentMedium"] = json!("H");
        critical["angle"] = json!((1.0_f64 / 2.35).asin().to_degrees());
        let answer = evaluate("tiltedAdmittances", critical, None).unwrap();
        assert_eq!(answer["series"][0]["s"]["re"], json!([0.0, 0.0]));
        assert_eq!(answer["series"][0]["p"]["re"], json!([null, null]));
        assert_eq!(answer["series"][0]["p"]["im"], json!([null, null]));
    }

    #[test]
    fn unsupported_inputs_reach_the_caller_as_errors() {
        let catalogs = Arc::new(Catalogs::new());
        for (call_name, options) in [
            ("tiltedAdmittances", json!({"normalize": true})),
            ("tiltedAdmittances", json!({"materials": []})),
            ("tiltedAdmittances", json!({"materials": ["missing:test"]})),
            ("tiltedAdmittances", json!({"incidentMedium": ""})),
            ("tiltedAdmittances", json!({"from": 600, "to": 550})),
            ("tiltedAdmittances", json!({"angle": 90})),
            ("tiltedAdmittances", json!({"step": 1e-12})),
            (
                "tiltedAdmittances",
                json!({"from": 1e300, "to": 2e300, "step": 1e300}),
            ),
            ("antireflectionLimit", json!({"clusters": 0.8})),
        ] {
            let err = call(call_name, std::slice::from_ref(&options), &catalogs).unwrap_err();
            assert_eq!(
                evaluate(call_name, options, None).unwrap_err(),
                err["message"]
            );
        }
    }
}
