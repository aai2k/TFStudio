use std::cell::RefCell;
use std::collections::HashSet;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tf_design::Design;
use tf_materials::Catalogs;
use tf_nk::{
    Channel, Characterization, Hooks, Polarization, Progress, Quantity, Request, Stopped,
    characterize_film,
};

use crate::automation::measured::MeasuredCurve;
use crate::automation::parse_design;
use crate::nk_run::WitnessRequest;

use super::{
    CallResult, Curves, FitSettings, Refs, Worksheet, design, error, optional, text, worksheet,
};

const SINGLE: &str = "characterizeFilm";
const BATCH: &str = "fitBatchMeasurements";

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Family {
    Photometry,
    Ellipsometry,
}

impl Family {
    fn quantities(self) -> [Quantity; 2] {
        match self {
            Self::Photometry => [Quantity::T, Quantity::R],
            Self::Ellipsometry => [Quantity::Psi, Quantity::Del],
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SettingsPatch {
    substrate_id: Option<String>,
    substrate_thickness_mm: Option<f64>,
    thickness_nm: Option<f64>,
    index_model: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Options {
    refs: Option<Refs>,
    position_ids: Option<Vec<String>>,
    #[serde(default)]
    settings: SettingsPatch,
    #[serde(default)]
    fix_thickness: bool,
    range_nm: Option<[f64; 2]>,
    #[serde(default)]
    values: bool,
}

impl Options {
    fn settings(&self, defaults: FitSettings, call: &str) -> Result<FitSettings, Value> {
        let settings = FitSettings {
            substrate_id: self
                .settings
                .substrate_id
                .clone()
                .unwrap_or(defaults.substrate_id),
            substrate_thickness_mm: self
                .settings
                .substrate_thickness_mm
                .unwrap_or(defaults.substrate_thickness_mm),
            thickness_nm: self.settings.thickness_nm.unwrap_or(defaults.thickness_nm),
            index_model: self
                .settings
                .index_model
                .clone()
                .unwrap_or(defaults.index_model),
        };
        settings.validate(call)?;
        if self
            .range_nm
            .is_some_and(|[low, high]| low <= 0.0 || high <= low)
        {
            return Err(error(format!(
                "{call}: rangeNm needs two positive wavelengths in ascending order"
            )));
        }
        Ok(settings)
    }
}

fn families(curves: &Curves<'_>, refs: &Refs) -> Vec<Family> {
    [Family::Photometry, Family::Ellipsometry]
        .into_iter()
        .filter(|family| {
            family
                .quantities()
                .into_iter()
                .any(|q| curves.get(refs, q).is_some())
        })
        .collect()
}

struct Job<'a> {
    position_id: Option<&'a str>,
    family: Family,
    refs: &'a Refs,
}

type AssignedCurve<'a> = (Quantity, &'a Value, MeasuredCurve<'a>);

fn check_ellipsometry(curves: &[AssignedCurve<'_>]) -> Result<(), &'static str> {
    let [(_, _, psi), (_, delta_record, delta)] = curves else {
        return Err("ellipsometryPair");
    };
    if delta_record["cosDelta"] == true {
        return Err("cosDelta");
    }
    if psi.aoi != delta.aoi {
        return Err("differentAngles");
    }
    Ok(())
}

struct Run<'a> {
    design: &'a Value,
    optical_design: Design,
    curves: Curves<'a>,
    options: &'a Options,
    settings: FitSettings,
    stop: &'a AtomicBool,
}

impl Run<'_> {
    fn channels(&self, job: &Job<'_>) -> Result<Vec<Channel>, &'static str> {
        let curves: Vec<_> = job
            .family
            .quantities()
            .into_iter()
            .filter_map(|q| {
                self.curves
                    .get(job.refs, q)
                    .map(|raw| (q, raw, MeasuredCurve::from(raw)))
            })
            .collect();
        if curves.is_empty() {
            return Err("noCurves");
        }
        if job.family == Family::Ellipsometry {
            check_ellipsometry(&curves)?;
        }
        if curves
            .iter()
            .any(|(_, raw, _)| text(&raw["side"], "front") != "front")
        {
            return Err("coatedFaceOnly");
        }
        if curves.iter().any(|(_, _, curve)| curve.points.len() < 8) {
            return Err("tooFewPoints");
        }
        Ok(curves
            .into_iter()
            .map(|(q, raw, curve)| {
                let (lambdas, values) = curve.points.into_iter().unzip();
                Channel {
                    quantity: q,
                    lambdas,
                    values,
                    aoi: Some(curve.aoi),
                    pol: Some(match curve.pol {
                        "s" => Polarization::S,
                        "p" => Polarization::P,
                        _ => Polarization::Avg,
                    }),
                    delta_convention: raw["deltaConvention"].as_str().map(str::to_owned),
                }
            })
            .collect())
    }

    fn solve(&self, job: &Job<'_>, listen: impl Fn(&Progress)) -> Result<Value, Stopped> {
        let mut value = json!({"positionId": job.position_id, "family": job.family});
        let channels = match self.channels(job) {
            Ok(channels) => channels,
            Err(reason) => {
                value["status"] = json!("skipped");
                value["reason"] = json!(reason);
                return Ok(value);
            }
        };
        let witness = WitnessRequest {
            incident: text(&self.design["incidentMedium"], "Air").into(),
            substrate: self.settings.substrate_id.clone(),
            exit: text(&self.design["exitMedium"], "Air").into(),
            substrate_thickness_mm: self.settings.substrate_thickness_mm,
            geometry: if job.family == Family::Photometry {
                "slab"
            } else {
                "coating"
            }
            .into(),
        };
        let sample = match witness.sample_media(&self.optical_design, &channels) {
            Ok(sample) => sample,
            Err(why) => {
                value["status"] = json!("failed");
                value["reason"] = json!(why.to_string());
                return Ok(value);
            }
        };
        let request = Request {
            channels,
            sample,
            index_model: Some(self.settings.index_model.clone()),
            thickness_nm: self.settings.thickness_nm,
            fix_thickness: self.options.fix_thickness,
            range_nm: self.options.range_nm,
        };
        let result = characterize_film(
            &request,
            &Hooks {
                stop: Some(self.stop),
                progress: Some(&listen),
            },
        )?;
        match &result {
            Characterization::Refused(refusal) => {
                value["status"] = json!("failed");
                value["reason"] = json!(refusal.error);
            }
            Characterization::Fitted(fit) => {
                value["status"] = json!(fit.thickness_status);
                value["thicknessNm"] = json!(fit.thickness_nm);
                value["fit"] = json!(fit.fit);
                value["residuals"] = json!(fit.residuals);
            }
        }
        if self.options.values {
            value["result"] = json!(result);
        }
        Ok(value)
    }
}

pub(in crate::automation) fn run(
    name: &str,
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    emit: impl FnMut(&str, Value),
) -> CallResult {
    let design = design(args, name)?;
    let options: Options = optional(args.get(1), name)?;
    let sheet = (name == BATCH)
        .then(|| worksheet(design, name))
        .transpose()?;
    let defaults = sheet.as_ref().map_or_else(
        || FitSettings::for_design(design),
        |sheet| sheet.settings.clone(),
    );
    let settings = options.settings(defaults, name)?;
    let run = Run {
        design,
        optical_design: parse_design(design, catalogs)?,
        curves: Curves::new(design),
        options: &options,
        settings,
        stop,
    };
    let emit = RefCell::new(emit);
    let progress = |value: Value| (emit.borrow_mut())("onProgress", json!([value]));
    match sheet {
        Some(sheet) => batch(&run, &sheet, progress),
        None => single(&run, progress),
    }
}

fn batch(run: &Run<'_>, sheet: &Worksheet, progress: impl Fn(Value)) -> CallResult {
    if run.options.refs.is_some() {
        return Err(error(format!(
            "{BATCH}: assign curves to the worksheet before fitting positions"
        )));
    }
    let ids = selected_ids(&sheet.positions, run.options.position_ids.as_deref())?;
    let jobs: Vec<_> = sheet
        .positions
        .iter()
        .filter(|pos| ids.as_ref().is_none_or(|ids| ids.contains(pos.id.as_str())))
        .flat_map(|pos| {
            let mut assigned = families(&run.curves, &pos.refs);
            if assigned.is_empty() {
                assigned.push(Family::Photometry);
            }
            assigned.into_iter().map(|family| Job {
                position_id: Some(&pos.id),
                family,
                refs: &pos.refs,
            })
        })
        .collect();
    let total = jobs.len();
    let mut results = Vec::with_capacity(total);
    for job in &jobs {
        if run.stop.load(Ordering::Relaxed) {
            break;
        }
        let done = results.len();
        let report = |stage, stage_done, stage_total| {
            progress(json!({
                "done": done, "total": total, "positionId": job.position_id, "family": job.family,
                "stage": stage, "stageDone": stage_done, "stageTotal": stage_total,
            }))
        };
        report("preparing", None, None);
        match run.solve(job, |p| report(p.stage, p.done, p.total)) {
            Ok(value) => results.push(value),
            Err(Stopped) => break,
        }
    }
    let completed = results.len();
    let stopped = completed < total;
    progress(
        json!({ "done": completed, "total": total, "stage": if stopped { "stopped" } else { "done" } }),
    );
    Ok(json!({ "results": results, "completed": completed, "total": total, "stopped": stopped }))
}

fn selected_ids<'a>(
    positions: &[super::Position],
    ids: Option<&'a [String]>,
) -> Result<Option<HashSet<&'a str>>, Value> {
    let Some(ids) = ids else { return Ok(None) };
    let known: HashSet<_> = positions
        .iter()
        .map(|position| position.id.as_str())
        .collect();
    for id in ids {
        if !known.contains(id.as_str()) {
            return Err(error(format!("{BATCH}: unknown position '{id}'")));
        }
    }
    Ok(Some(ids.iter().map(String::as_str).collect()))
}

fn single(run: &Run<'_>, report: impl Fn(Value)) -> CallResult {
    if run.options.position_ids.is_some() {
        return Err(error(format!(
            "{SINGLE}: use refs to select the measured curves"
        )));
    }
    let refs = run
        .options
        .refs
        .as_ref()
        .ok_or_else(|| error(format!("{SINGLE}: give curve IDs in refs")))?;
    run.curves.validate(refs, SINGLE, "refs")?;
    let assigned = families(&run.curves, refs);
    let [family] = assigned.as_slice() else {
        return Err(error(format!(
            "{SINGLE}: select T, R or both, or select a Ψ/Δ pair"
        )));
    };
    let job = Job {
        position_id: None,
        family: *family,
        refs,
    };
    Ok(run
        .solve(&job, |p| report(json!(p)))
        .unwrap_or_else(|Stopped| json!({"status": "stopped"})))
}
