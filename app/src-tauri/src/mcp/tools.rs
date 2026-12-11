use std::path::Path;
use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_materials::Catalogs;

use super::live::Binding;
use super::reports::{self, array, merge, take};
use crate::automation;

type Answer = Result<Value, String>;

#[derive(Default)]
pub(super) struct Designs(Vec<DesignEntry>);

struct DesignEntry {
    design: Arc<Value>,
    binding: Option<Binding>,
}

impl Designs {
    pub fn get(&self, id: &str) -> Result<&Arc<Value>, String> {
        self.index(id).map(|index| &self.0[index].design)
    }

    pub fn binding(&self, id: &str) -> Result<Option<&Binding>, String> {
        self.index(id).map(|index| self.0[index].binding.as_ref())
    }

    pub fn add(&mut self, design: Value) -> String {
        self.add_with_binding(design, None)
    }

    pub fn add_with_binding(&mut self, design: Value, binding: Option<Binding>) -> String {
        self.0.push(DesignEntry {
            design: Arc::new(design),
            binding,
        });
        format!("d{}", self.0.len())
    }

    fn index(&self, id: &str) -> Result<usize, String> {
        lookup_id(id, 'd', self.0.len()).ok_or_else(|| {
            let ids = joined_ids('d', self.0.len());
            let known = if ids.is_empty() {
                "none yet; open or create one"
            } else {
                &ids
            };
            format!("Unknown design '{id}'. Designs: {known}")
        })
    }

    fn replace(&mut self, id: &str, design: Value) -> Answer {
        let index = self.index(id)?;
        let view = design_view(id, &design, false);
        self.0[index].design = Arc::new(design);
        Ok(view)
    }

    pub fn set_from_app(&mut self, id: Option<&str>, design: Value, binding: Binding) -> Answer {
        let view = if let Some(id) = id {
            let view = self.replace(id, design)?;
            let index = self.index(id)?;
            self.0[index].binding = Some(binding.clone());
            view
        } else {
            let id = self.add_with_binding(design, Some(binding.clone()));
            design_view(&id, self.get(&id)?, false)
        };
        Ok(with_binding(view, &binding))
    }

    pub fn confirm_apply(
        &mut self,
        id: &str,
        submitted: &Arc<Value>,
        before: &Binding,
        design: Value,
        binding: Binding,
    ) -> Answer {
        let index = self.index(id)?;
        let entry = &mut self.0[index];
        let same_binding = entry.binding.as_ref() == Some(before);
        let session_changed = !same_binding || !Arc::ptr_eq(&entry.design, submitted);
        let mut view = with_binding(design_view(id, &design, false), &binding);
        if same_binding {
            entry.binding = Some(binding);
            if !session_changed {
                entry.design = Arc::new(design);
            }
        }
        if session_changed {
            view["sessionChanged"] = json!(true);
        }
        Ok(view)
    }

    fn list(&self) -> Value {
        json!({"designs": self.0.iter().map(|entry| &entry.design).enumerate().map(|(index, design)| json!({
            "designId": format!("d{}", index + 1), "name": design["name"],
            "frontLayers": array(&design["frontLayers"]).len(),
            "backLayers": array(&design["backLayers"]).len(),
        })).collect::<Vec<_>>()})
    }
}

fn with_binding(mut view: Value, binding: &Binding) -> Value {
    view["appDesignId"] = json!(binding.app_design_id);
    view["appRevision"] = json!(binding.revision);
    view
}

pub(super) fn lookup_id(id: &str, prefix: char, len: usize) -> Option<usize> {
    let suffix = id.strip_prefix(prefix)?;
    if suffix.starts_with('0') || !suffix.bytes().all(|ch| ch.is_ascii_digit()) {
        return None;
    }
    suffix
        .parse::<usize>()
        .ok()
        .filter(|&index| (1..=len).contains(&index))
        .map(|index| index - 1)
}

pub(super) fn joined_ids(prefix: char, len: usize) -> String {
    (1..=len)
        .map(|index| format!("{prefix}{index}"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn layers(design: &Value, key: &str) -> Vec<Value> {
    array(&design[key]).iter().enumerate().map(|(index, layer)| {
        let mut view = json!({"index": index, "material": layer["material"], "thickness": layer["thickness"]});
        if layer["locked"] == true {
            view["locked"] = json!(true);
        }
        view
    }).collect()
}

pub(super) fn same_layers(a: &Value, b: &Value) -> bool {
    ["frontLayers", "backLayers"].into_iter().all(|side| {
        let lhs = layers(a, side);
        let rhs = layers(b, side);
        lhs.len() == rhs.len()
            && lhs.iter().zip(rhs).all(|(a, b)| {
                a["material"] == b["material"]
                    && a["thickness"].as_f64() == b["thickness"].as_f64()
                    && a["locked"] == b["locked"]
            })
    })
}

fn design_view(id: &str, design: &Value, full: bool) -> Value {
    let mut view = json!({
        "designId": id, "name": design["name"],
        "surfaceMode": design["surfaceMode"].as_str().unwrap_or("front_only"),
        "mfEvalMode": design["mfEvalMode"].as_str().unwrap_or("side"),
        "incidentMedium": design["incidentMedium"], "exitMedium": design["exitMedium"],
        "substrate": {"material": design["substrate"]["material"], "thicknessMm": design["substrate"]["thickness"]},
    });
    for (key, value) in [
        ("stressTemperatureC", &design["stress"]["temperatureC"]),
        (
            "depositionTemperatureC",
            &design["stress"]["depositionTemperatureC"],
        ),
        ("temperatureC", &design["temperatureC"]),
    ] {
        if value.is_number() {
            view[key] = value.clone();
        }
    }
    if design["substrate"]["diameterMm"].is_number() {
        view["substrate"]["diameterMm"] = design["substrate"]["diameterMm"].clone();
    }
    if design["cone"].is_object() {
        view["cone"] = design["cone"].clone();
    }
    view["referenceWavelength"] = design["referenceWavelength"].clone();
    view["front"] = json!(layers(design, "frontLayers"));
    view["back"] = json!(layers(design, "backLayers"));
    let environment_count = array(&design["environments"]).len();
    if environment_count > 1 {
        view["environmentCount"] = json!(environment_count);
    }
    let operands = array(&design["meritOperands"]);
    if full {
        view["meritRows"] = json!(operands);
        view["specification"] = json!(array(&design["qualifiers"]));
    } else {
        view["meritRowCount"] = json!(operands.len());
    }
    view
}

pub(super) struct Tools {
    pub catalogs: Arc<Catalogs>,
    pub designs: Designs,
}

impl Tools {
    pub fn new(catalogs: Arc<Catalogs>) -> Self {
        Self {
            catalogs,
            designs: Designs::default(),
        }
    }

    fn run(&self, name: &str, args: Vec<Value>) -> Answer {
        automation::call(name, args, &self.catalogs).map_err(automation_error)
    }

    pub fn call(&mut self, name: &str, mut opts: Map<String, Value>) -> Answer {
        let values = remove(&mut opts, "values") == true;
        let id = remove(&mut opts, "designId");
        let id = id.as_str().unwrap_or_default();
        match name {
            "newDesign" => {
                let design = self.run(name, vec![Value::Object(opts)])?;
                Ok(self.add_design(design))
            }
            "openDesign" => {
                let design = self.run(name, vec![path(&mut opts, "path", true)?])?;
                Ok(self.add_design(design))
            }
            "copyDesign" => {
                let design = (**self.designs.get(id)?).clone();
                Ok(self.add_design(design))
            }
            "showDesign" => Ok(design_view(id, self.designs.get(id)?, true)),
            "listDesigns" => Ok(self.designs.list()),
            "findMaterials" => self
                .run(name, vec![remove(&mut opts, "query")])
                .map(|materials| json!({"materials": materials})),
            "materialNK" | "materialDispersion" => self.material(name, id, opts, values),
            "antireflectionLimit" | "tiltedAdmittances" => {
                self.standalone_optics(name, id, opts, values)
            }
            "readSpectrumFile"
            | "readEllipsometryFile"
            | "readZemaxCoating"
            | "readCodevCoating" => {
                let file = path(&mut opts, "path", false)?;
                let result = self.run(name, vec![file, Value::Object(opts)])?;
                Ok(reports::file(name, result, values))
            }
            _ => self.design_call(name, id, opts, values),
        }
    }

    pub(super) fn add_design(&mut self, design: Value) -> Value {
        let id = self.designs.add(design);
        design_view(
            &id,
            &self
                .designs
                .0
                .last()
                .expect("just inserted a design")
                .design,
            false,
        )
    }

    fn standalone_optics(
        &self,
        name: &str,
        id: &str,
        opts: Map<String, Value>,
        values: bool,
    ) -> Answer {
        let mut args = vec![Value::Object(opts)];
        if !id.is_empty() {
            args.push((**self.designs.get(id)?).clone());
        }
        let report = self.run(name, args)?;
        Ok(if name == "antireflectionLimit" {
            reports::antireflection_limit(report, values)
        } else {
            reports::tilted_admittances(report, values)
        })
    }

    fn material(&self, name: &str, id: &str, mut opts: Map<String, Value>, values: bool) -> Answer {
        let material = remove(&mut opts, "material");
        let args = if name == "materialNK" {
            remove(&mut opts, "wavelengths")
        } else {
            Value::Object(opts)
        };
        let design = if id.is_empty() {
            Value::Null
        } else {
            (**self.designs.get(id)?).clone()
        };
        let result = self.run(name, vec![material, args, design])?;
        Ok(if name == "materialDispersion" {
            reports::adapt(name, result, values)
        } else {
            result
        })
    }

    fn design_call(
        &mut self,
        name: &str,
        id: &str,
        opts: Map<String, Value>,
        values: bool,
    ) -> Answer {
        let design = Arc::clone(self.designs.get(id)?);
        match name {
            "addMeasuredCurves" => self.add_measured(id, &design, opts),
            "setBatchMeasurements" => {
                let next = self.run(name, vec![(*design).clone(), opts["worksheet"].clone()])?;
                let report = self.run("batchMeasurements", vec![next.clone()])?;
                self.designs
                    .replace(id, next)
                    .map(|view| merge(view, report))
            }
            "fitMeasured" => self.fit_measured(id, &design, opts),
            "setPulseSpectrum" => self.pulse(id, &design, opts),
            "saveDesign"
            | "measuredDifference"
            | "exportMeasuredCurves"
            | "saveZemaxCoating"
            | "importZemaxCoating"
            | "saveCodevCoating"
            | "importCodevCoating"
            | "exportProcess" => self.file(name, id, &design, opts, values),
            "setMerit" | "setSpecification" => self.set_scoring(name, id, &design, opts),
            "setDesignSetup" | "insertLayer" | "deleteLayer" | "setLayer" | "stackFromFormula"
            | "scaleThicknesses" | "quantize" | "flipLayers" | "copySide" | "addEnvironment"
            | "setEnvironment" | "removeEnvironment" | "applyEdgeFilter" | "insertNeedle"
            | "cleanDesign" | "perturb" => self.edit(name, id, &design, opts),
            _ => self.report(name, id, &design, opts, values),
        }
    }

    fn set_scoring(
        &mut self,
        name: &str,
        id: &str,
        design: &Value,
        mut opts: Map<String, Value>,
    ) -> Answer {
        let (field, score) = if name == "setMerit" {
            ("rows", "merit")
        } else {
            ("checks", "checkSpecification")
        };
        let rows = remove(&mut opts, field);
        let empty_spec = name == "setSpecification" && array(&rows).is_empty();
        let next = self.run(name, vec![design.clone(), rows])?;
        let result = if empty_spec {
            let design = tf_design::Design::from_json(&next.to_string())
                .map_err(|error| error.to_string())?;
            json!({"passed": false, "passing": 0, "total": 0, "mode": tf_optics::resolve_eval_mode(&design).name(), "rows": []})
        } else {
            self.run(score, vec![next.clone()])?
        };
        self.designs.replace(id, next)?;
        Ok(merge(json!({"designId": id}), result))
    }

    fn edit(
        &mut self,
        name: &str,
        id: &str,
        design: &Value,
        mut opts: Map<String, Value>,
    ) -> Answer {
        let mut args = vec![design.clone()];
        match name {
            "setEnvironment" | "removeEnvironment" => args.push(remove(&mut opts, "environment")),
            "insertNeedle" => args.push(remove(&mut opts, "candidate")),
            _ => {}
        }
        args.push(Value::Object(opts));
        let mut result = self.run(name, args)?;
        match name {
            "cleanDesign" => {
                self.designs.replace(id, take(&mut result, "design"))?;
                Ok(merge(json!({"designId": id}), result))
            }
            "perturb" => {
                let view = self.designs.replace(id, take(&mut result, "design"))?;
                Ok(merge(view, result))
            }
            _ => self.designs.replace(id, result),
        }
    }

    fn report(
        &self,
        name: &str,
        id: &str,
        design: &Value,
        mut opts: Map<String, Value>,
        values: bool,
    ) -> Answer {
        if name == "designDifferences" {
            let other = remove(&mut opts, "otherId");
            let other_design = self.designs.get(other.as_str().unwrap_or_default())?;
            let result = self.run(name, vec![design.clone(), (**other_design).clone()])?;
            return Ok(merge(
                json!({"designId": id, "otherId": other}),
                reports::adapt(name, result, values),
            ));
        }
        let bands = remove(&mut opts, "bands");
        let env_all = opts.get("env").is_some_and(|env| env == "all");
        let result = self.run(name, vec![design.clone(), Value::Object(opts)])?;
        let answer = match name {
            "environments" => json!({"environments": result}),
            "spectrum" => reports::per_environment(env_all, result, |raw| {
                self.spectrum_report(raw, &bands, values)
            })?,
            "bandFeature"
            | "layerSensitivity"
            | "merit"
            | "checkSpecification"
            | "stress"
            | "batchMeasurements"
            | "batchMeasurementSurface" => result,
            _ => reports::per_environment(env_all, result, |result| {
                Ok(reports::adapt(name, result, values))
            })?,
        };
        Ok(merge(json!({"designId": id}), answer))
    }

    fn spectrum_report(&self, mut raw: Value, bands: &Value, values: bool) -> Answer {
        let options = if bands.is_null() {
            json!({})
        } else {
            json!({"bands": bands})
        };
        let summary = self.run("summarize", vec![raw.clone(), options])?;
        let mut report = json!({
            "evalMode": take(&mut raw, "evalMode"), "outOfRange": take(&mut raw, "outOfRange"),
            "summary": summary,
        });
        if values {
            report["lambda"] = take(&mut raw, "lambda");
            report["angles"] = take(&mut raw, "angles");
        }
        Ok(report)
    }

    fn file(
        &mut self,
        name: &str,
        id: &str,
        design: &Value,
        mut opts: Map<String, Value>,
        values: bool,
    ) -> Answer {
        let key = if name == "exportProcess" {
            "folder"
        } else {
            "path"
        };
        let file = path(&mut opts, key, name == "saveDesign")?;
        let mut result = self.run(name, vec![design.clone(), file.clone(), json!(opts)])?;
        let response = match name {
            "saveDesign" => json!({"saved": file, "designId": id}),
            "saveZemaxCoating" => json!({"designId": id, "path": file}),
            "saveCodevCoating" => json!({"designId": id, "path": file, "warnings": result}),
            "exportProcess" => json!({"designId": id, "paths": result}),
            "importZemaxCoating" | "importCodevCoating" => {
                let mut view = self.designs.replace(id, take(&mut result, "design"))?;
                view["warnings"] = take(&mut result, "warnings");
                view
            }
            "exportMeasuredCurves" => {
                let curves = opts.get("curves").and_then(Value::as_array).map_or_else(
                    || {
                        let spectra = array(&design["measuredCurves"]);
                        if spectra.is_empty() {
                            array(&design["measuredEllipsometry"]).len()
                        } else {
                            spectra.len()
                        }
                    },
                    Vec::len,
                );
                json!({"designId": id, "path": file, "curves": curves})
            }
            _ => merge(
                json!({"designId": id}),
                reports::adapt(name, result, values),
            ),
        };
        Ok(response)
    }

    fn add_measured(&mut self, id: &str, design: &Value, mut opts: Map<String, Value>) -> Answer {
        let file = path(&mut opts, "path", false)?;
        let call = if remove(&mut opts, "ellipsometry") == true {
            "readEllipsometryFile"
        } else {
            "readSpectrumFile"
        };
        let picks = remove(&mut opts, "curves");
        let read = self.run(call, vec![file, Value::Object(opts)])?;
        let all = array(&read["curves"]);
        let selected = if let Some(picks) = picks.as_array() {
            picks.iter().map(|pick| {
                let found = if let Some(number) = pick.as_f64() {
                    (number >= 0.0 && number < all.len() as f64 && number.fract() == 0.0)
                        .then(|| &all[number as usize])
                } else {
                    all.iter().find(|item| item["name"] == *pick)
                };
                found.cloned().ok_or_else(|| {
                    let names = all.iter().filter_map(|curve| curve["name"].as_str()).collect::<Vec<_>>().join(", ");
                    format!("curves names the file's curves by name or number from 0: {names}; not {pick}")
                })
            }).collect::<Result<Vec<_>, _>>()?
        } else {
            all.to_vec()
        };
        let next = self.run("addMeasuredCurves", vec![design.clone(), json!(selected)])?;
        let mut view = self.designs.replace(id, next.clone())?;
        let names = |curves: &[Value]| {
            curves
                .iter()
                .map(|curve| curve["name"].clone())
                .collect::<Vec<_>>()
        };
        view["added"] = json!(names(&selected));
        view["measuredCurves"] = json!(names(array(&next["measuredCurves"])));
        view["ellipsometryCurves"] = json!(names(array(&next["measuredEllipsometry"])));
        Ok(view)
    }

    fn fit_measured(&mut self, id: &str, design: &Value, mut opts: Map<String, Value>) -> Answer {
        let curve = remove(&mut opts, "curve");
        let next = self.run(
            "fitMeasured",
            vec![design.clone(), curve, Value::Object(opts)],
        )?;
        let before = array(&design["meritOperands"]);
        let block = array(&next["meritOperands"]).iter().find(|row| {
            row["type"] == "MCURVE" && !before.iter().any(|old| old["id"] == row["id"])
        });
        let lambdas = block.map_or(&[][..], |row| array(&row["sampleLambdas"]));
        let report = reports::range(lambdas, "points");
        self.designs
            .replace(id, next)
            .map(|view| merge(view, report))
    }

    fn pulse(&mut self, id: &str, design: &Value, mut opts: Map<String, Value>) -> Answer {
        if opts.contains_key("path") == opts.contains_key("rows") {
            return Err("give either path or rows".into());
        }
        let spectrum = if opts.contains_key("path") {
            path(&mut opts, "path", false)?
        } else {
            let rows = remove(&mut opts, "rows");
            if let Some((index, row)) = array(&rows)
                .iter()
                .enumerate()
                .find(|(_, row)| !(2..=3).contains(&array(row).len()))
            {
                return Err(format!(
                    "rows[{index}] is [wavelength nm, intensity] or [wavelength nm, intensity, phase rad], not {row}"
                ));
            }
            rows
        };
        let next = self.run("setPulseSpectrum", vec![design.clone(), spectrum])?;
        let rows = array(&next["pulseSpectrum"]["rows"]).len();
        let mut view = self.designs.replace(id, next)?;
        view["rows"] = json!(rows);
        Ok(view)
    }
}

fn remove(options: &mut Map<String, Value>, key: &str) -> Value {
    options.shift_remove(key).unwrap_or(Value::Null)
}

fn path(options: &mut Map<String, Value>, key: &str, tfs: bool) -> Answer {
    let file = remove(options, key);
    let name = file.as_str().unwrap_or_default();
    let path = Path::new(name);
    if !path.is_absolute() {
        return Err(format!("{key} is an absolute path, not '{name}'"));
    }
    if tfs
        && !path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("tfs"))
    {
        return Err("path names a .tfs file".into());
    }
    Ok(file)
}

pub(super) fn automation_error(error: Value) -> String {
    let message = error["message"]
        .as_str()
        .map_or_else(|| error.to_string(), str::to_owned);
    match (error["code"].as_str(), error["fields"]["call"].as_str()) {
        (Some("oneEnvironment"), Some("setMerit")) => {
            message.replace("the row takes no env", "a row takes no env")
        }
        (Some("unknownOption"), Some("setSpecification")) => {
            let row = &error["fields"]["row"];
            let field = error["fields"]["option"].as_str().unwrap_or_default();
            let fields = array(&error["fields"]["options"])
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(", ");
            format!(
                "setSpecification: check {row}: '{field}' is not a field of a check; a check takes {fields}"
            )
        }
        _ => message,
    }
}
