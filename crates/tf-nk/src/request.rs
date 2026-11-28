//! What a characterization is asked: the measured curves, the witness they were measured on,
//! the model to fit and the thickness to start from or hold.

use crate::sample::{Geometry, Polarization, Quantity};
use num_complex::Complex64;
use serde::{Deserialize, Deserializer};
use std::collections::HashMap;

/// A list of numbers in which `null` is a value that is not a number.
fn numbers<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<f64>, D::Error> {
    let values: Vec<Option<f64>> = Deserialize::deserialize(deserializer)?;
    Ok(values.into_iter().map(|v| v.unwrap_or(f64::NAN)).collect())
}

fn number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f64, D::Error> {
    let value: Option<f64> = Deserialize::deserialize(deserializer)?;
    Ok(value.unwrap_or(f64::NAN))
}

fn not_a_number() -> f64 {
    f64::NAN
}

/// One measured curve, its wavelengths in nm ascending.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub quantity: Quantity,
    #[serde(deserialize_with = "numbers")]
    pub lambdas: Vec<f64>,
    #[serde(deserialize_with = "numbers")]
    pub values: Vec<f64>,
    /// Angle of incidence, degrees; none is normal incidence.
    #[serde(default)]
    pub aoi: Option<f64>,
    #[serde(default)]
    pub pol: Option<Polarization>,
    /// `azzam`, the sign an instrument writes, or `reversed`; none is `azzam`.
    #[serde(default)]
    pub delta_convention: Option<String>,
}

impl Channel {
    pub(crate) fn azzam(&self) -> bool {
        self.delta_convention
            .as_deref()
            .is_none_or(|name| name.is_empty() || name == "azzam")
    }
}

/// n and k of a medium at each wavelength of [`Sample::lambdas`].
#[derive(Clone, Debug, Deserialize)]
pub struct NkRows {
    #[serde(deserialize_with = "numbers")]
    pub n: Vec<f64>,
    #[serde(deserialize_with = "numbers")]
    pub k: Vec<f64>,
}

/// The witness: the media in front of the film, under it and behind the substrate, sampled at
/// every wavelength any curve holds.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    #[serde(deserialize_with = "numbers")]
    pub lambdas: Vec<f64>,
    pub incident: NkRows,
    pub substrate: NkRows,
    pub exit: NkRows,
    #[serde(default)]
    pub substrate_thickness_mm: Option<f64>,
    #[serde(default)]
    pub geometry: Geometry,
}

/// A characterization request.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub channels: Vec<Channel>,
    pub sample: Sample,
    /// `cauchy`, `sellmeier` or `drude-lorentz`; none is `cauchy`.
    #[serde(default)]
    pub index_model: Option<String>,
    /// The approximate thickness, nm, or the thickness held.
    #[serde(default = "not_a_number", deserialize_with = "number")]
    pub thickness_nm: f64,
    #[serde(default)]
    pub fix_thickness: bool,
    /// The wavelengths to fit between, nm.
    #[serde(default)]
    pub range_nm: Option<[f64; 2]>,
}

impl Request {
    pub(crate) fn index_model_name(&self) -> &str {
        self.index_model.as_deref().unwrap_or("cauchy")
    }
}

/// The sample's media read at a wavelength: the sampled value at that wavelength, or, for one
/// the sample does not hold, the nearest it does.
pub(crate) struct Media {
    lambdas: Vec<f64>,
    at: HashMap<u64, usize>,
    incident: Vec<Complex64>,
    substrate: Vec<Complex64>,
    exit: Vec<Complex64>,
    pub substrate_thickness_mm: f64,
    pub geometry: Geometry,
}

#[derive(Clone, Copy)]
pub(crate) enum Medium {
    Incident,
    Substrate,
    Exit,
}

impl Media {
    pub fn new(sample: &Sample) -> Media {
        let rows = |rows: &NkRows| {
            rows.n
                .iter()
                .zip(&rows.k)
                .map(|(n, k)| Complex64::new(*n, *k))
                .collect()
        };
        let mut at = HashMap::new();
        for (index, lambda) in sample.lambdas.iter().enumerate() {
            at.insert(lambda.to_bits(), index);
        }
        Media {
            lambdas: sample.lambdas.clone(),
            at,
            incident: rows(&sample.incident),
            substrate: rows(&sample.substrate),
            exit: rows(&sample.exit),
            substrate_thickness_mm: sample.substrate_thickness_mm.unwrap_or(1.0),
            geometry: sample.geometry,
        }
    }

    fn position(&self, lambda: f64) -> Option<usize> {
        if let Some(&index) = self.at.get(&lambda.to_bits()) {
            return Some(index);
        }
        if self.lambdas.is_empty() {
            return None;
        }
        let (mut low, mut high) = (0, self.lambdas.len() - 1);
        while high - low > 1 {
            let middle = (low + high) / 2;
            if self.lambdas[middle] < lambda {
                low = middle;
            } else {
                high = middle;
            }
        }
        Some(
            if (self.lambdas[low] - lambda).abs() <= (self.lambdas[high] - lambda).abs() {
                low
            } else {
                high
            },
        )
    }

    pub fn index(&self, medium: Medium, lambda: f64) -> Complex64 {
        let rows = match medium {
            Medium::Incident => &self.incident,
            Medium::Substrate => &self.substrate,
            Medium::Exit => &self.exit,
        };
        self.position(lambda)
            .and_then(|i| rows.get(i).copied())
            .unwrap_or(Complex64::new(f64::NAN, f64::NAN))
    }

    pub fn row(&self, medium: Medium, lambdas: &[f64]) -> Vec<Complex64> {
        lambdas.iter().map(|&l| self.index(medium, l)).collect()
    }
}
