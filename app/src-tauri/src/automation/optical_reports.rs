mod color;
mod delay;
mod dispersion;
mod ellipsometry;
mod integrals;
pub(crate) mod standalone;
mod stack;

use super::wire::wire_number;
use super::{CallResult, error, parse_design};
use serde_json::{Map, Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{EvalMode, resolve_eval_mode, wavelength_grid_up_to};

const MAX_POINTS: usize = 1_000_000;

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let options = args.first().unwrap_or(&Value::Null);
    if name == "antireflectionLimit" {
        return standalone::antireflection_limit(options, args.get(1), Some(Arc::clone(catalogs)));
    }
    if name == "tiltedAdmittances" {
        return standalone::tilted_admittances(options, args.get(1), Some(Arc::clone(catalogs)));
    }
    if name == "materialDispersion" {
        return dispersion::material_dispersion(args, catalogs);
    }
    if name == "colorDifference" {
        return color::difference(args);
    }
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let options = args.get(1).unwrap_or(&Value::Null);
    match name {
        "color" => color::color(&design, options),
        "integrals" => integrals::integrals(&design, options),
        "admittance" => stack::admittance(&design, options),
        "electricField" => stack::electric_field(&design, options),
        "groupDelay" => delay::report(&design, options),
        "ellipsometry" => ellipsometry::spectrum(&design, options),
        "ellipsometryVsAngle" => ellipsometry::angular(&design, options),
        _ => Err(error(format!("Unknown optical report '{name}'."))),
    }
}

fn series(values: &[f64]) -> Vec<Value> {
    values.iter().copied().map(wire_number).collect()
}

fn polarized<'a>(
    spectrum: &'a tf_optics::cone::ConeSpectrum,
    pol: &str,
) -> &'a tf_optics::PolarizedSpectrum {
    match pol {
        "s" => &spectrum.s,
        "p" => &spectrum.p,
        _ => &spectrum.average,
    }
}

struct Options<'a> {
    call: &'static str,
    raw: &'a Value,
}

impl<'a> Options<'a> {
    fn new(call: &'static str, raw: &'a Value, known: &[&str]) -> Result<Self, Value> {
        if !raw.is_object() && !raw.is_null() {
            return Err(error(format!(
                "{call}: the options are an object of {}",
                known.join(", ")
            )));
        }
        if let Some(option) = raw
            .as_object()
            .and_then(|fields| fields.keys().find(|key| !known.contains(&key.as_str())))
        {
            return Err(unknown_option(call, option, known));
        }
        Ok(Self { call, raw })
    }

    fn number(
        &self,
        field: &str,
        default: f64,
        takes: &str,
        valid: impl Fn(f64) -> bool,
    ) -> Result<f64, Value> {
        match self.raw.get(field) {
            None if valid(default) => Ok(default),
            Some(value) => value
                .as_f64()
                .filter(|number| valid(*number))
                .ok_or_else(|| self.bad(field, takes)),
            None => Err(self.bad(field, takes)),
        }
    }

    fn choice(
        &self,
        field: &str,
        default: &'a str,
        choices: &[&str],
        takes: &str,
    ) -> Result<&'a str, Value> {
        match self.raw.get(field) {
            None => Ok(default),
            Some(value) => value
                .as_str()
                .filter(|choice| choices.contains(choice))
                .ok_or_else(|| self.bad(field, takes)),
        }
    }

    fn bad(&self, field: &str, takes: &str) -> Value {
        bad_value(self.call, field, takes, self.raw.get(field))
    }

    fn one_side(&self, design: &Design) -> Result<&'a str, Value> {
        let default = if design.surface_mode.as_deref() == Some("back_only") {
            "back"
        } else {
            "front"
        };
        self.choice("side", default, &["front", "back"], "'front' or 'back'")
    }

    fn view_side(&self, design: &Design) -> Result<EvalMode, Value> {
        let side = self.choice(
            "side",
            resolve_eval_mode(design).name(),
            &["front", "back", "total"],
            "'front', 'back' or 'total'",
        )?;
        Ok(EvalMode::from_name(side).expect("a validated evaluation side"))
    }

    fn wavelength(&self, design: &Design) -> Result<f64, Value> {
        self.number(
            "wavelength",
            design
                .reference_wavelength_nm
                .filter(|x| *x != 0.0)
                .unwrap_or(550.0),
            "a wavelength in nm above 0",
            positive,
        )
    }

    fn angle(&self) -> Result<f64, Value> {
        self.number(
            "angle",
            0.0,
            "an angle of incidence in degrees, 0 <= angle < 90",
            valid_angle,
        )
    }

    fn pol(&self) -> Result<&'a str, Value> {
        self.choice("pol", "avg", &["avg", "s", "p"], "'avg', 's' or 'p'")
    }

    fn band(&self, first: &str, last: &str, default: [f64; 2]) -> Result<[f64; 2], Value> {
        let read = |field, default| self.raw.get(field).map_or(Some(default), Value::as_f64);
        let low = read(first, default[0]);
        let high = read(last, default[1]);
        if let Some((low, high)) = low.zip(high).filter(|(low, high)| *low > 0.0 && low < high) {
            return Ok([low, high]);
        }
        let seen = |field, default: f64| {
            self.raw
                .get(field)
                .cloned()
                .unwrap_or_else(|| json!(default))
        };
        Err(json!({
            "code": "wavelengthRange",
            "message": format!("{}: {first} and {last} are wavelengths in nm, 0 < {first} < {last}", self.call),
            "fields": { "call": self.call, "from": seen(first, default[0]), "to": seen(last, default[1]) },
        }))
    }

    fn step(&self) -> Result<f64, Value> {
        self.number("step", 0.5, "a wavelength step in nm above 0", positive)
    }

    fn grid(&self, band: [f64; 2], step: f64, count: usize) -> Result<Vec<f64>, Value> {
        wavelength_grid_up_to(band[0], band[1], step, MAX_POINTS / count).map_err(|_| {
            error(format!(
                "{}: more than {MAX_POINTS} points (wavelengths times angles); take a larger step",
                self.call
            ))
        })
    }
}

fn unknown_option(call: &str, option: &str, known: &[&str]) -> Value {
    json!({
        "code": "unknownOption",
        "message": format!("{call}: unknown option '{option}'; the options are {}", known.join(", ")),
        "fields": { "call": call, "option": option, "options": known },
    })
}

fn bad_value(call: &str, field: &str, takes: &str, value: Option<&Value>) -> Value {
    let shown = value.map_or("undefined".into(), Value::to_string);
    let mut fields = Map::from_iter([
        ("call".into(), json!(call)),
        ("option".into(), json!(field)),
        ("takes".into(), json!(takes)),
    ]);
    if let Some(value) = value {
        fields.insert("value".into(), value.clone());
    }
    json!({"code": "badValue", "message": format!("{call}: {field} is {takes}, not {shown}"), "fields": fields})
}

fn positive(value: f64) -> bool {
    value > 0.0
}

fn valid_angle(value: f64) -> bool {
    (0.0..90.0).contains(&value)
}

fn require_resolved(design: &Design) -> Result<(), Value> {
    let missing = design.unresolved_materials();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )))
    }
}

fn range_notices(design: &Design, band: [f64; 2], mode: &str) -> Result<Vec<Value>, Value> {
    let mode = EvalMode::from_name(mode).expect("a validated evaluation side");
    super::optics::range_notices_for(design, band, mode)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated(substrate: &str) -> Value {
        json!({
            "name": "Report checks", "substrate": { "material": substrate },
            "incidentMedium": "Air", "exitMedium": "Air", "referenceWavelength": 550.0,
            "surfaceMode": "front_only",
            "frontLayers": [{ "id": "a", "material": "SiO2", "thickness": 100.0 }],
            "backLayers": [],
        })
    }

    fn run(name: &str, args: &[Value]) -> Value {
        call(name, args, &Arc::new(Catalogs::new())).unwrap()
    }

    fn close(actual: &Value, expected: f64) {
        let number = actual.as_f64().unwrap();
        assert!((number - expected).abs() < 1e-8, "{number} vs {expected}");
    }

    // Pinned JS tests/api_admittance_field.mjs checks the Macleod sign for Ag
    // and that each layer contributes exactly the requested number of samples.
    #[test]
    fn admittance_and_electric_field_keep_the_legacy_sign_and_grid() {
        let design = coated("Ag");
        let locus = run("admittance", &[design]);
        let index = run(
            "materialDispersion",
            &[
                json!("Ag"),
                json!({ "from": 549, "to": 551, "thickness": 1e-9 }),
            ],
        );
        assert_eq!(locus["s"]["boundaries"].as_array().unwrap().len(), 2);
        close(&locus["s"]["etaSubstrate"]["im"], -3.598_179_710_883);
        assert_eq!(index["name"], "Ag (Silver)");
        close(&index["groupIndex"][0], 0.071_596_268_956);

        let field = run(
            "electricField",
            &[
                coated("BK7"),
                json!({ "pointsPerLayer": 7, "depthUnit": "QWOT" }),
            ],
        );
        assert_eq!(field["z"].as_array().unwrap().len(), 8);
        assert_eq!(field["layers"][0]["number"], 1);
        close(&field["incidentAmplitude"], 27.449_237_281_457);
        close(&field["depth"][7], 1.061_753_371_977);
        assert!(
            (field["depth"][7].as_f64().unwrap()
                - field["layers"][0]["depthEnd"].as_f64().unwrap())
            .abs()
                < 1e-12
        );
    }

    // Pinned JS tests/api_color_integrals.mjs checks Tvis against the colour's
    // Y/100 on coincident nodes and compares colours under a common white.
    #[test]
    fn color_and_integrals_agree_on_the_luminous_transmittance() {
        let design = coated("BK7");
        let color = run(
            "color",
            &[design.clone(), json!({"quantity": "T", "step": 1})],
        );
        let integrals = run(
            "integrals",
            &[design, json!({"step": 1, "custom": [{"key": "mine"}]})],
        );
        let first = &integrals["rows"][0];
        assert_eq!(first["key"], "Tvis");
        assert_eq!(integrals["rows"][10]["key"], "mine");
        close(&color["Y"], 97.148_718_212_521);
        assert!(
            (first["value"].as_f64().unwrap() - color["Y"].as_f64().unwrap() / 100.0).abs()
                <= 1e-12
        );
        let diff = run("colorDifference", &[color.clone(), color]);
        assert_eq!(diff["dE00"].as_f64(), Some(0.0));
    }

    // Pinned JS tests/api_ellipsometry.mjs and tests/api_group_delay.mjs exercise
    // the angular endpoint, ordered incidence angles, and explicit delay grids.
    #[test]
    fn ellipsometry_and_group_delay_return_the_requested_grids() {
        let design = coated("BK7");
        let spectral = run(
            "ellipsometry",
            &[
                design.clone(),
                json!({"from": 550, "to": 555, "step": 3, "angles": [65, 55]}),
            ],
        );
        assert_eq!(spectral["wavelength"], json!([550.0, 553.0, 555.0]));
        assert_eq!(spectral["angles"][1]["angle"].as_f64(), Some(55.0));
        close(&spectral["angles"][0]["psi"][0], 16.019_239_408_022);
        let angular = run(
            "ellipsometryVsAngle",
            &[
                design.clone(),
                json!({"angleStart": 45, "angleEnd": 50, "angleStep": 1}),
            ],
        );
        assert_eq!(
            angular["angle"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()
                .as_f64(),
            Some(50.0)
        );
        close(&angular["delta"][0], 178.584_273_878_563);
        let delay = run(
            "groupDelay",
            &[
                design,
                json!({"from": 550, "to": 555, "step": 3, "reference": 553, "response": "T"}),
            ],
        );
        assert_eq!(delay["wavelength"], json!([550.0, 553.0, 555.0]));
        assert_eq!(delay["phase"][1].as_f64(), Some(0.0));
        assert_eq!(delay["reference"].as_f64(), Some(553.0));
        close(&delay["gd"][0], 0.498_316_665_984);
    }
}
