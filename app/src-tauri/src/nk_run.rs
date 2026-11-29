//! The n, k and thickness fit the n,k Characterization window starts: off the window's thread,
//! with each stage it reaches sent as an event and a Stop that ends it where it is. The witness's
//! media are the design's materials, sampled at every measured wavelength. These types cross into
//! TypeScript: `npm run types` writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_nk::{
    Channel, Geometry, Hooks, NkRows, Progress, Request, Sample, Stopped, characterize_film,
};
use ts_rs::TS;

/// The event a run's messages come as.
pub const EVENT: &str = "characterization";

/// The witness the curves were measured on, its media by the ids of their materials.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct WitnessRequest {
    pub incident: String,
    pub substrate: String,
    pub exit: String,
    pub substrate_thickness_mm: f64,
    /// `slab` (the film, the substrate and its back face) or `coating` (the film on a
    /// semi-infinite substrate).
    pub geometry: String,
}

/// What the n,k Characterization window asks of a run.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CharacterizationRequest {
    /// The design as the interface holds it, in the shape of a design file, with the definitions
    /// of the witness's materials.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The measured curves, each `{ quantity, lambdas, values, aoi, pol, deltaConvention }`:
    /// `T` and `R` as fractions or `PSI` and `DEL` in degrees, wavelengths in nm ascending.
    #[ts(type = "unknown")]
    pub channels: Value,
    pub sample: WitnessRequest,
    /// `cauchy`, `sellmeier` or `drude-lorentz`.
    pub index_model: String,
    /// The approximate thickness, nm, or the thickness held.
    pub thickness_nm: Option<f64>,
    pub fix_thickness: bool,
    /// The wavelengths to fit between, nm.
    pub range_nm: Option<[f64; 2]>,
}

/// Every wavelength any curve holds, ascending, each once.
fn channel_lambdas(channels: &[Channel]) -> Vec<f64> {
    let mut lambdas: Vec<f64> = channels
        .iter()
        .flat_map(|c| c.lambdas.iter().copied())
        .filter(|l| l.is_finite())
        .collect();
    lambdas.sort_by(f64::total_cmp);
    lambdas.dedup();
    lambdas
}

impl CharacterizationRequest {
    /// The fit's request: the curves as sent, and the witness's media read from the design's
    /// materials (resolved against `catalogs` as well) at every measured wavelength. A material
    /// that does not resolve is an error.
    pub fn fit_request(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Request, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        let channels: Vec<Channel> =
            serde_json::from_value(self.channels.clone()).map_err(|e| AppError::BadSetting {
                name: "channels".into(),
                value: e.to_string(),
            })?;
        let sample = self.sample.sample_media(&design, &channels)?;
        Ok(Request {
            channels,
            sample,
            index_model: Some(self.index_model.clone()),
            thickness_nm: self.thickness_nm.unwrap_or(f64::NAN),
            fix_thickness: self.fix_thickness,
            range_nm: self.range_nm,
        })
    }
}

impl WitnessRequest {
    pub(crate) fn sample_media(
        &self,
        design: &Design,
        channels: &[Channel],
    ) -> Result<Sample, AppError> {
        let lambdas = channel_lambdas(channels);
        let rows = |id: &str| -> Result<NkRows, AppError> {
            let material = design.material(id)?;
            let (n, k) = lambdas
                .iter()
                .map(|&lambda| {
                    let nk = material.nk(lambda);
                    (nk.n, nk.k)
                })
                .unzip();
            Ok(NkRows { n, k })
        };
        Ok(Sample {
            incident: rows(&self.incident)?,
            substrate: rows(&self.substrate)?,
            exit: rows(&self.exit)?,
            lambdas,
            substrate_thickness_mm: Some(self.substrate_thickness_mm),
            geometry: if self.geometry == "coating" {
                Geometry::Coating
            } else {
                Geometry::Slab
            },
        })
    }
}

/// One message of a run. `finished` is the last: `end` is `done` with the fit or the reason it
/// has none in `result`, `stopped`, or `failed` with the `error`.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CharacterizationEvent {
    Started {
        run: u32,
    },
    /// The stage the run has reached: `held`, `scan` (with the `total` of trial thicknesses),
    /// `ranking` (with `done` of `total`), `final` or `points`.
    Progress {
        run: u32,
        stage: String,
        done: Option<u32>,
        total: Option<u32>,
    },
    Finished {
        run: u32,
        #[ts(type = "unknown")]
        result: Option<Value>,
        end: String,
        error: Option<String>,
    },
}

/// Where a run's messages go.
pub trait Sink: Send + Sync {
    fn send(&self, event: CharacterizationEvent);
}

#[cfg(not(target_arch = "wasm32"))]
impl<R: tauri::Runtime> Sink for tauri::AppHandle<R> {
    fn send(&self, event: CharacterizationEvent) {
        use tauri::Emitter;
        let _ = self.emit(EVENT, event);
    }
}

fn count(value: Option<usize>) -> Option<u32> {
    value.map(|v| u32::try_from(v).unwrap_or(u32::MAX))
}

/// Runs the fit of `request` as run `run` and sends its messages to `sink`, the last of them the
/// one that says how it ended.
pub fn execute(
    run: u32,
    request: &CharacterizationRequest,
    catalogs: Option<Arc<Catalogs>>,
    cancel: &AtomicBool,
    sink: &dyn Sink,
) {
    sink.send(CharacterizationEvent::Started { run });
    let listen = |progress: &Progress| {
        sink.send(CharacterizationEvent::Progress {
            run,
            stage: progress.stage.to_string(),
            done: count(progress.done),
            total: count(progress.total),
        });
    };
    let outcome = request.fit_request(catalogs).map(|fit| {
        characterize_film(
            &fit,
            &Hooks {
                stop: Some(cancel),
                progress: Some(&listen),
            },
        )
    });
    let finished =
        |result: Option<Value>, end: &str, error: Option<String>| CharacterizationEvent::Finished {
            run,
            result,
            end: end.into(),
            error,
        };
    sink.send(match outcome {
        Ok(Ok(answer)) => match serde_json::to_value(&answer) {
            Ok(result) => finished(Some(result), "done", None),
            Err(error) => finished(None, "failed", Some(error.to_string())),
        },
        Ok(Err(Stopped)) => finished(None, "stopped", None),
        Err(error) => finished(None, "failed", Some(error.to_string())),
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Mutex;
    use tf_design::Layer;
    use tf_optics::{EvalMode, spectrum};

    #[derive(Default)]
    struct Collector(Mutex<Vec<CharacterizationEvent>>);

    impl Sink for Collector {
        fn send(&self, event: CharacterizationEvent) {
            self.0.lock().unwrap().push(event);
        }
    }

    /// R and T of 100 nm of TiO2 on a 1 mm BK7 witness, both faces, at normal incidence.
    fn request() -> CharacterizationRequest {
        let lambdas: Vec<f64> = (0..=50).map(|i| 400.0 + 8.0 * i as f64).collect();
        let mut film = Design::new("witness");
        film.front_layers = vec![Layer::new("builtin:TiO2", 100.0)];
        let measured = spectrum(&film, &lambdas, 0.0, EvalMode::Total)
            .unwrap()
            .average();
        let bare = Design::new("witness");
        CharacterizationRequest {
            design: serde_json::to_value(&bare).unwrap(),
            channels: json!([
                { "quantity": "T", "lambdas": lambdas, "values": measured.transmittance },
                { "quantity": "R", "lambdas": lambdas, "values": measured.reflectance },
            ]),
            sample: WitnessRequest {
                incident: bare.incident_medium().into(),
                substrate: bare.substrate.material.clone(),
                exit: bare.exit_medium().into(),
                substrate_thickness_mm: 1.0,
                geometry: "slab".into(),
            },
            index_model: "cauchy".into(),
            thickness_nm: Some(100.0),
            fix_thickness: true,
            range_nm: None,
        }
    }

    fn run_of(
        request: &CharacterizationRequest,
        cancel: &AtomicBool,
    ) -> Vec<CharacterizationEvent> {
        let sink = Collector::default();
        execute(4, request, None, cancel, &sink);
        sink.0.into_inner().unwrap()
    }

    #[test]
    fn a_run_tells_its_stages_and_ends_with_the_film() {
        let events = run_of(&request(), &AtomicBool::new(false));
        assert_eq!(
            events.first(),
            Some(&CharacterizationEvent::Started { run: 4 })
        );
        let stages: Vec<&str> = events
            .iter()
            .filter_map(|e| match e {
                CharacterizationEvent::Progress { stage, .. } => Some(stage.as_str()),
                _ => None,
            })
            .collect();
        assert_eq!(stages, ["scan", "ranking", "final", "points"]);
        let Some(CharacterizationEvent::Finished {
            result: Some(result),
            end,
            ..
        }) = events.last()
        else {
            panic!("no fit: {:?}", events.last());
        };
        assert_eq!(end, "done");
        assert_eq!(result["thicknessStatus"], "held");
        let fit: tf_nk::Fit = serde_json::from_value(result["fit"].clone()).unwrap();
        // The library's TiO2 is a table the model can follow to a few parts in a thousand, the
        // accuracy the JavaScript app's own synthetic cases hold for an 80 nm TiO2 film.
        let truth = Design::new("t").material("builtin:TiO2").unwrap().nk(550.0);
        assert!(
            (fit.nk(550.0).0 - truth.n).abs() < 5e-3,
            "{:?}",
            fit.nk(550.0)
        );
    }

    #[test]
    fn a_stop_ends_the_run_and_a_missing_material_is_refused() {
        let events = run_of(&request(), &AtomicBool::new(true));
        assert!(matches!(
            events.last(),
            Some(CharacterizationEvent::Finished { end, result: None, .. }) if end == "stopped"
        ));
        let mut missing = request();
        missing.sample.substrate = "user:Gone".into();
        assert!(missing.fit_request(None).is_err());
        let events = run_of(&missing, &AtomicBool::new(false));
        assert!(matches!(
            events.last(),
            Some(CharacterizationEvent::Finished { end, error: Some(_), .. }) if end == "failed"
        ));
    }

    #[test]
    fn the_witness_is_sampled_at_every_wavelength_any_curve_holds() {
        let mut request = request();
        request.channels = json!([
            { "quantity": "T", "lambdas": [500.0, 400.0, 600.0], "values": [0.9, 0.9, 0.9] },
            { "quantity": "R", "lambdas": [450.0, 500.0], "values": [0.1, 0.1] },
        ]);
        let fit = request.fit_request(None).unwrap();
        assert_eq!(fit.sample.lambdas, [400.0, 450.0, 500.0, 600.0]);
        assert_eq!(fit.sample.substrate.n.len(), 4);
        assert!(fit.sample.substrate.n.iter().all(|n| *n > 1.5 && *n < 1.54));
    }
}
