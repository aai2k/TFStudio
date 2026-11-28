//! Stochastic production runs on a witness chip. Each simulation walks the front
//! coating from the substrate outward and reports its results in design order.

mod broadband;
mod config;
mod fit;
mod monochromatic;
mod optical;
mod plan;
mod preview;
mod rate;

pub use config::{CutStrategy, IndexDelta, MonitorRow, SimulationSettings, Simulator};
pub use plan::monitor_plan;
pub use preview::monitor_preview;

use crate::MonitorError;
use optical::{Film, Optics, Sampler};
use rate::{Rate, Rng};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use tf_design::Design;
use tf_materials::Material;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerResult {
    pub target_nm: f64,
    pub actual_nm: f64,
    pub estimated_nm: f64,
    pub cut_seconds: f64,
    /// Wall-clock layer duration, including shutter close.
    pub duration_seconds: f64,
    pub rate_nm_per_second: f64,
    pub material: String,
    pub index_delta: IndexDelta,
    pub strategy: Option<CutStrategy>,
}

struct LayerOptics<'a> {
    chip: &'a Optics<'a>,
    truth: &'a [Film<'a>],
    model: &'a [Film<'a>],
    truth_below: &'a [f64],
    model_below: &'a [f64],
}

impl LayerOptics<'_> {
    fn pair(&self, waves: &[f64]) -> Result<(Sampler, Sampler), MonitorError> {
        Ok((
            self.chip.build(waves, self.truth, self.truth_below)?,
            self.chip.build(waves, self.model, self.model_below)?,
        ))
    }
}

struct RunState<'a> {
    rng: Rng,
    drift: f64,
    elapsed: f64,
    rate_history: HashMap<String, (f64, f64)>,
    stop: &'a AtomicBool,
    settings: &'a SimulationSettings,
}

impl RunState<'_> {
    fn check_stop(&self) -> Result<(), MonitorError> {
        if self.stop.load(Ordering::Relaxed) {
            Err(MonitorError::Stopped)
        } else {
            Ok(())
        }
    }

    fn measured(&mut self, value: f64, time: f64) -> f64 {
        let sig = &self.settings.sig;
        let relative = self.rng.noise(sig.random_pct / 100.0);
        let absolute = self.rng.noise(sig.abs_noise_pct / 100.0);
        value * (1.0 + relative) + absolute + self.drift * time
    }

    fn shutter_delay(&mut self) -> f64 {
        (self.settings.shutter_delay_mean_s + self.rng.noise(self.settings.shutter_delay_rms_s))
            .max(0.0)
    }
}

struct LayerRun<'a> {
    optics: LayerOptics<'a>,
    rate: Rate,
    initial_rate: f64,
    target: f64,
    plan: MonitorRow,
    excluded: bool,
}

struct Cut {
    actual: f64,
    estimate: f64,
    time: f64,
    rate: f64,
    last_rate: f64,
    elapsed: f64,
}

impl LayerRun<'_> {
    fn timed_cut(&self, rate: f64, planned: Option<f64>, rng: &mut Rng) -> (f64, f64) {
        let relative = rng.noise(self.plan.sigma_rel_pct) / 100.0;
        let clock = planned.map_or(self.target, |planned| rate * (self.target / planned));
        let d = (clock * (1.0 + relative)).max(0.0);
        (d, d / rate)
    }
}

/// Simulate a seeded deposition. The progress callback reports completed layers
/// in deposition order, including zero-thickness layers.
pub fn simulate_monitoring(
    design: &Design,
    simulator: Simulator,
    settings: &SimulationSettings,
    stop: &AtomicBool,
    mut progress: impl FnMut(usize, usize),
) -> Result<Vec<LayerResult>, MonitorError> {
    settings.mon.validate()?;
    let mut rng = Rng::new(settings.seed);
    let lasers = if simulator == Simulator::Broadband {
        settings.mon.waves()?
    } else {
        Vec::new()
    };
    let samples = Materials::new(design, settings, &mut rng)?;
    let films = samples.films();
    let chip = witness(design, settings, &samples);
    let drift = rng.noise(settings.sig.drift_pct_per_1000s) / 100.0 / 1000.0;
    let mut state = RunState {
        rng,
        drift,
        elapsed: 0.0,
        rate_history: HashMap::new(),
        stop,
        settings,
    };
    let total = design.front_layers.len();
    let mut results = Vec::with_capacity(total);
    let mut built = vec![0.0; total];
    let mut estimated = vec![0.0; total];
    for (index, layer) in design.front_layers.iter().enumerate().rev() {
        state.check_stop()?;
        let id = layer.material.as_deref().unwrap_or("Air");
        let target = layer.thickness_nm.unwrap_or(0.0).max(0.0);
        let (plan, excluded) = plan_for(design, settings, index);
        let mut result = LayerResult {
            target_nm: target,
            actual_nm: 0.0,
            estimated_nm: 0.0,
            cut_seconds: 0.0,
            duration_seconds: 0.0,
            rate_nm_per_second: 0.0,
            material: id.into(),
            index_delta: samples.deltas[index],
            strategy: (simulator == Simulator::Monochromatic).then_some(plan.strategy),
        };
        if target > 0.0 {
            let optics = LayerOptics {
                chip: &chip,
                truth: &films.truth[index..],
                model: &films.model[index..],
                truth_below: &built[index + 1..],
                model_below: if simulator == Simulator::Monochromatic {
                    &built[index + 1..]
                } else {
                    &estimated[index + 1..]
                },
            };
            let rate = settings.rates.get(id).copied().unwrap_or_default();
            let initial_rate = rate.start(
                state.rate_history.get(id).copied(),
                state.elapsed,
                &mut state.rng,
            );
            let run = LayerRun {
                optics,
                rate,
                initial_rate,
                target,
                plan,
                excluded,
            };
            let cut = match simulator {
                Simulator::Broadband => broadband::run_layer(&run, &lasers, &mut state),
                Simulator::Monochromatic => monochromatic::run_layer(&run, &mut state),
            }?;
            state.elapsed += cut.elapsed;
            state
                .rate_history
                .insert(id.into(), (cut.last_rate, state.elapsed));
            built[index] = cut.actual;
            estimated[index] = cut.estimate;
            result.actual_nm = cut.actual;
            result.estimated_nm = cut.estimate;
            result.cut_seconds = cut.time;
            result.duration_seconds = cut.elapsed;
            result.rate_nm_per_second = cut.rate;
        }
        results.push(result);
        progress(total - index, total);
    }
    results.reverse();
    Ok(results)
}

fn plan_for(design: &Design, settings: &SimulationSettings, index: usize) -> (MonitorRow, bool) {
    let mut row = settings.mon_table.get(index).copied().unwrap_or_default();
    if row.lambda <= 0.0 {
        row.lambda = design.reference_wavelength_nm.unwrap_or(550.0);
    }
    let excluded = settings.exclude_layers.contains(&index);
    if excluded {
        row.strategy = CutStrategy::Time;
        row.sigma_rel_pct = settings
            .rel_thk_err_by_layer
            .get(&index)
            .copied()
            .unwrap_or(0.0);
    }
    (row, excluded)
}

struct Materials<'a> {
    ambient: Material,
    glass: Material,
    nominal: Vec<Material>,
    deposited: Vec<Material>,
    ids: Vec<&'a str>,
    deltas: Vec<IndexDelta>,
}

struct ResolvedFilms<'a> {
    model: Vec<Film<'a>>,
    truth: Vec<Film<'a>>,
}

impl<'a> Materials<'a> {
    fn new(
        design: &'a Design,
        cfg: &SimulationSettings,
        rng: &mut Rng,
    ) -> Result<Self, MonitorError> {
        let ambient = design.material("Air")?.into_owned();
        let glass = design.material(glass_id(design, cfg))?.into_owned();
        let nominal = design
            .front_layers
            .iter()
            .map(|layer| design.layer_material(layer).map(|m| m.into_owned()))
            .collect::<Result<Vec<_>, _>>()?;
        let ids = design
            .front_layers
            .iter()
            .map(|layer| layer.material.as_deref().unwrap_or("Air"))
            .collect::<Vec<_>>();
        let mut drawn = HashMap::new();
        let deltas = ids
            .iter()
            .map(|&id| {
                if cfg.per_material {
                    *drawn.entry(id).or_insert_with(|| draw_delta(cfg, id, rng))
                } else {
                    draw_delta(cfg, id, rng)
                }
            })
            .collect::<Vec<_>>();
        let deposited = nominal
            .iter()
            .zip(&deltas)
            .map(|(m, d)| m.shifted(d.dn, d.dk))
            .collect();
        Ok(Self {
            ambient,
            glass,
            nominal,
            deposited,
            ids,
            deltas,
        })
    }

    fn films(&self) -> ResolvedFilms<'_> {
        ResolvedFilms {
            model: films_with_ids(&self.nominal, &self.ids),
            truth: films_with_ids(&self.deposited, &self.ids),
        }
    }
}

fn films_with_ids<'a>(materials: &'a [Material], ids: &[&'a str]) -> Vec<Film<'a>> {
    materials
        .iter()
        .zip(ids)
        .map(|(material, id)| Film { material, id })
        .collect()
}

fn draw_delta(cfg: &SimulationSettings, id: &str, rng: &mut Rng) -> IndexDelta {
    if let Some(delta) = cfg.mat_dev.get(id) {
        IndexDelta {
            dn: delta.re_n_syst + rng.noise(delta.re_n_rand),
            dk: delta.im_n_syst + rng.noise(delta.im_n_rand),
            inh: delta.syst_inh,
        }
    } else {
        IndexDelta {
            dn: rng.noise(cfg.sigma_re_n),
            dk: rng.noise(cfg.sigma_im_n),
            inh: 0.0,
        }
    }
}

fn glass_id<'a>(design: &'a Design, cfg: &'a SimulationSettings) -> &'a str {
    cfg.mon
        .chip_material
        .as_deref()
        .filter(|id| !id.is_empty())
        .unwrap_or(&design.substrate.material)
}

fn witness<'a>(
    design: &'a Design,
    cfg: &'a SimulationSettings,
    materials: &'a Materials<'_>,
) -> Optics<'a> {
    let (quantity, polarization) = cfg.mon.selection();
    Optics {
        ambient: &materials.ambient,
        glass: &materials.glass,
        glass_id: glass_id(design, cfg),
        thickness_mm: design.substrate.thickness_mm.unwrap_or(1.0),
        angle_deg: cfg.mon.theta,
        quantity,
        polarization,
    }
}
