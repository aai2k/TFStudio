//! What a characterization answers, in the shape the n,k Characterization window reads.

use crate::diagnostics::Diagnostics;
use crate::envelope::Envelope;
use crate::fits::{Fit, Summary};
use crate::lsq::Spread;
use crate::sample::Quantity;
use serde::ser::{Serialize, SerializeMap, Serializer};

/// Values by measured quantity, in the order the curves came, written as an object keyed by the
/// quantity's name. A quantity set again keeps its place.
#[derive(Clone, Debug, PartialEq)]
pub struct QuantityMap<T>(Vec<(Quantity, T)>);

impl<T> Default for QuantityMap<T> {
    fn default() -> Self {
        QuantityMap(Vec::new())
    }
}

impl<T> QuantityMap<T> {
    pub fn insert(&mut self, quantity: Quantity, value: T) {
        match self.0.iter_mut().find(|(q, _)| *q == quantity) {
            Some(entry) => entry.1 = value,
            None => self.0.push((quantity, value)),
        }
    }

    pub fn get(&self, quantity: Quantity) -> Option<&T> {
        self.0.iter().find(|(q, _)| *q == quantity).map(|(_, v)| v)
    }

    pub fn iter(&self) -> impl Iterator<Item = &(Quantity, T)> {
        self.0.iter()
    }

    pub fn keys(&self) -> impl Iterator<Item = Quantity> + '_ {
        self.0.iter().map(|(q, _)| *q)
    }
}

impl<T: Serialize> Serialize for QuantityMap<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.0.len()))?;
        for (quantity, value) in &self.0 {
            map.serialize_entry(quantity.name(), value)?;
        }
        map.end()
    }
}

/// n and k solved at each wavelength beside the fitted model.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pointwise {
    pub lambdas: Vec<f64>,
    pub n: Vec<f64>,
    pub k: Vec<f64>,
    pub resolved: Vec<bool>,
    pub solved_extinction: bool,
}

/// A finished fit: the film's thickness and model, the measurement and what the model gives
/// for it, the pointwise constants, and what can be believed of it.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilmFit {
    pub thickness_nm: f64,
    /// `fitted`, `held`, or `unresolved` for an opaque metal whose thickness was assumed.
    pub thickness_status: &'static str,
    pub thickness_spread_nm: Option<f64>,
    pub fit: Fit,
    pub index_model: String,
    pub lambdas: Vec<f64>,
    pub measured: QuantityMap<Vec<f64>>,
    pub calculated: QuantityMap<Vec<f64>>,
    pub residuals: QuantityMap<Summary>,
    pub pointwise: Pointwise,
    pub envelope: Option<Envelope>,
    pub resampled: Vec<Quantity>,
    pub spread: Option<Spread>,
    pub diagnostics: Diagnostics,
}

/// Why no fit came back: `noOverlap`, `tooFewPoints` (with `points`),
/// `ellipsometryNormalIncidence`, `noThickness`, `thicknessUndetermined`, `notInvertible`,
/// `singleSurfaceSpectrum` or `noModel`, the last five with the envelope the curves gave.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct Refusal {
    pub error: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub envelope: Option<Option<Envelope>>,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(untagged)]
pub enum Characterization {
    Fitted(Box<FilmFit>),
    Refused(Refusal),
}
