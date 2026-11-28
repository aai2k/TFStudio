use super::rate::Rate;
use crate::{MonitorError, Polarization, Quantity};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Simulator {
    Broadband,
    Monochromatic,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SimulationSettings {
    pub seed: u32,
    pub rates: HashMap<String, Rate>,
    pub mat_dev: HashMap<String, MaterialError>,
    pub per_material: bool,
    pub sigma_re_n: f64,
    pub sigma_im_n: f64,
    pub sigma_thk_abs_nm: f64,
    pub sigma_thk_rel_pct: f64,
    pub shutter_delay_mean_s: f64,
    pub shutter_delay_rms_s: f64,
    pub mon: MonitorSettings,
    pub sig: SignalErrors,
    pub mon_table: Vec<MonitorRow>,
    pub exclude_layers: HashSet<usize>,
    pub rel_thk_err_by_layer: HashMap<usize, f64>,
    pub fit_start_frac: f64,
}

impl Default for SimulationSettings {
    fn default() -> Self {
        Self {
            seed: 1,
            rates: HashMap::new(),
            mat_dev: HashMap::new(),
            per_material: true,
            sigma_re_n: 0.0,
            sigma_im_n: 0.0,
            sigma_thk_abs_nm: 0.0,
            sigma_thk_rel_pct: 0.0,
            shutter_delay_mean_s: 0.0,
            shutter_delay_rms_s: 0.0,
            mon: MonitorSettings::default(),
            sig: SignalErrors::default(),
            mon_table: Vec::new(),
            exclude_layers: HashSet::new(),
            rel_thk_err_by_layer: HashMap::new(),
            fit_start_frac: 0.6,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MaterialError {
    pub re_n_syst: f64,
    pub re_n_rand: f64,
    pub im_n_syst: f64,
    pub im_n_rand: f64,
    pub syst_inh: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct IndexDelta {
    pub dn: f64,
    pub dk: f64,
    pub inh: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MonitorSettings {
    #[serde(rename = "char")]
    pub quantity: String,
    pub theta: f64,
    pub polarization: String,
    pub chip_material: Option<String>,
    pub lambda_start: f64,
    pub lambda_end: f64,
    pub n_points: usize,
    pub scan_interval_sec: f64,
    pub confirm_scans: usize,
}

impl Default for MonitorSettings {
    fn default() -> Self {
        Self {
            quantity: "T".into(),
            theta: 0.0,
            polarization: "avg".into(),
            chip_material: None,
            lambda_start: 400.0,
            lambda_end: 1000.0,
            n_points: 41,
            scan_interval_sec: 0.5,
            confirm_scans: 2,
        }
    }
}

impl MonitorSettings {
    pub(super) fn waves(&self) -> Result<Vec<f64>, MonitorError> {
        let count = self.n_points.max(3);
        if count > 4000 || self.lambda_start <= 0.0 || self.lambda_end <= self.lambda_start {
            return Err(MonitorError::Settings(
                "Use an increasing wavelength band and at most 4000 scan points".into(),
            ));
        }
        let step = (self.lambda_end - self.lambda_start) / (count - 1) as f64;
        Ok((0..count)
            .map(|i| self.lambda_start + i as f64 * step)
            .collect())
    }

    pub(super) fn scan_count(&self, target: f64, rate: f64) -> Result<usize, MonitorError> {
        let nominal_time = target / rate;
        let budget = (2.0 * nominal_time).max(nominal_time + 10.0 / rate);
        let count = (budget / self.scan_interval_sec).ceil();
        if !count.is_finite() || count > 1_000_000.0 {
            return Err(MonitorError::Settings("The layer requires more than one million scans. Increase the scan interval or deposition rate".into()));
        }
        Ok((count as usize).max(2))
    }

    pub(super) fn selection(&self) -> (Quantity, Polarization) {
        (
            Quantity::from_name(&self.quantity),
            Polarization::from_name(&self.polarization),
        )
    }

    pub(super) fn validate(&self) -> Result<(), MonitorError> {
        if self.scan_interval_sec < 1e-6 || !self.scan_interval_sec.is_finite() {
            return Err(MonitorError::Settings(
                "Use a positive scan interval of at least one microsecond".into(),
            ));
        }
        if self.confirm_scans > 1000 {
            return Err(MonitorError::Settings(
                "Use at most 1000 confirmation scans".into(),
            ));
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SignalErrors {
    pub random_pct: f64,
    pub abs_noise_pct: f64,
    pub drift_pct_per_1000s: f64,
}

impl Default for SignalErrors {
    fn default() -> Self {
        Self {
            random_pct: 1.0,
            abs_noise_pct: 0.0,
            drift_pct_per_1000s: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CutStrategy {
    #[default]
    Turning,
    Level,
    Time,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MonitorRow {
    pub lambda: f64,
    pub strategy: CutStrategy,
    pub order: usize,
    pub sigma_rel_pct: f64,
}

impl Default for MonitorRow {
    fn default() -> Self {
        Self {
            lambda: 0.0,
            strategy: CutStrategy::Turning,
            order: 1,
            sigma_rel_pct: 0.0,
        }
    }
}
