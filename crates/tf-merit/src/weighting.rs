//! The source and the detector a weighted integral is taken with, from the specs a row carries.
//!
//! A source is `{ "id": "D65" | "D50" | "A" | "E" | "AM1.5G" | "blackbody" | "custom", "T":
//! kelvin, "table": [[nm, value], ...] }` and a detector `{ "id": "photopic" | "flat" |
//! "custom", "table": ... }`. A spec with no id, an id that is not one of these, or a custom
//! one with no table is equal energy for a source and flat for a detector.

use serde_json::Value;
use tf_color::{
    Illuminant, PHOTOPIC_RANGE_NM, SOLAR_RANGE_NM, blackbody_spd, illuminant_spd, photopic_v,
    solar_irradiance,
};

/// The wavelengths, in nm, the CIE tables of the D65 and D50 illuminants cover.
const ILLUMINANT_TABLE_RANGE_NM: [f64; 2] = [380.0, 780.0];

/// The wavelengths, in nm, illuminant A is taken over.
const ILLUMINANT_A_RANGE_NM: [f64; 2] = [200.0, 4000.0];

/// The range of a source or a detector with no bounds of its own.
const UNBOUNDED_NM: [f64; 2] = [0.0, 1e9];

/// A blackbody's temperature when the spec gives none, K: the Sun's.
const DEFAULT_BLACKBODY_K: f64 = 5778.0;

/// A table of wavelength and value, sorted by wavelength, read linearly between its rows and
/// as 0 outside them.
#[derive(Clone, Debug, PartialEq)]
struct Table {
    lambdas_nm: Vec<f64>,
    values: Vec<f64>,
}

impl Table {
    fn of(spec: &Value) -> Option<Table> {
        let rows = spec
            .get("table")?
            .as_array()
            .filter(|rows| !rows.is_empty())?;
        let number = |row: &Value, column: usize| {
            row.get(column).and_then(Value::as_f64).unwrap_or(f64::NAN)
        };
        let mut sorted: Vec<(f64, f64)> = rows
            .iter()
            .map(|row| (number(row, 0), number(row, 1)))
            .collect();
        sorted.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        Some(Table {
            lambdas_nm: sorted.iter().map(|row| row.0).collect(),
            values: sorted.iter().map(|row| row.1).collect(),
        })
    }

    /// The first and the last wavelength of the table, nm.
    fn span(&self) -> [f64; 2] {
        [
            self.lambdas_nm[0],
            self.lambdas_nm[self.lambdas_nm.len() - 1],
        ]
    }

    fn at(&self, lambda_nm: f64) -> f64 {
        let n = self.lambdas_nm.len();
        if lambda_nm < self.lambdas_nm[0] || lambda_nm > self.lambdas_nm[n - 1] {
            return 0.0;
        }
        let (mut left, mut right) = (0, n - 1);
        while left + 1 < right {
            let middle = (left + right) / 2;
            if self.lambdas_nm[middle] <= lambda_nm {
                left = middle;
            } else {
                right = middle;
            }
        }
        let width = self.lambdas_nm[right] - self.lambdas_nm[left];
        // `x || 1`: a width of 0 or that is not a number reads as 1.
        let width = if width == 0.0 || width.is_nan() {
            1.0
        } else {
            width
        };
        let t = (lambda_nm - self.lambdas_nm[left]) / width;
        self.values[left] * (1.0 - t) + self.values[right] * t
    }
}

#[derive(Clone, Debug, PartialEq)]
enum Source {
    Illuminant(Illuminant),
    Solar,
    Blackbody(f64),
    Custom(Table),
}

#[derive(Clone, Debug, PartialEq)]
enum Detector {
    Photopic,
    Flat,
    Custom(Table),
}

/// The weight `S(lambda) D(lambda)` of a source and a detector.
#[derive(Clone, Debug, PartialEq)]
pub struct Weighting {
    source: Source,
    detector: Detector,
}

fn source_of(spec: Option<&Value>) -> Source {
    let equal_energy = Source::Illuminant(Illuminant::E);
    let Some(spec) = spec else {
        return equal_energy;
    };
    match spec.get("id").and_then(Value::as_str) {
        Some("D65") => Source::Illuminant(Illuminant::D65),
        Some("D50") => Source::Illuminant(Illuminant::D50),
        Some("A") => Source::Illuminant(Illuminant::A),
        Some("AM1.5G") => Source::Solar,
        Some("blackbody") => Source::Blackbody(
            spec.get("T")
                .and_then(Value::as_f64)
                .filter(|t| t.is_finite())
                .unwrap_or(DEFAULT_BLACKBODY_K),
        ),
        Some("custom") => Table::of(spec).map_or(equal_energy, Source::Custom),
        _ => equal_energy,
    }
}

fn detector_of(spec: Option<&Value>) -> Detector {
    let Some(spec) = spec else {
        return Detector::Flat;
    };
    match spec.get("id").and_then(Value::as_str) {
        Some("photopic") => Detector::Photopic,
        Some("custom") => Table::of(spec).map_or(Detector::Flat, Detector::Custom),
        _ => Detector::Flat,
    }
}

impl Weighting {
    /// The weight the specs name; either may be missing.
    pub fn of(source: Option<&Value>, detector: Option<&Value>) -> Weighting {
        Weighting {
            source: source_of(source),
            detector: detector_of(detector),
        }
    }

    /// The wavelengths, in nm, the source and the detector both cover: where the weight can be
    /// more than 0.
    pub fn range_nm(&self) -> [f64; 2] {
        let source = match &self.source {
            Source::Illuminant(Illuminant::D65 | Illuminant::D50) => ILLUMINANT_TABLE_RANGE_NM,
            Source::Illuminant(Illuminant::A) => ILLUMINANT_A_RANGE_NM,
            Source::Illuminant(Illuminant::E) | Source::Blackbody(_) => UNBOUNDED_NM,
            Source::Solar => SOLAR_RANGE_NM,
            Source::Custom(table) => table.span(),
        };
        let detector = match &self.detector {
            Detector::Photopic => PHOTOPIC_RANGE_NM,
            Detector::Flat => UNBOUNDED_NM,
            Detector::Custom(table) => table.span(),
        };
        [source[0].max(detector[0]), source[1].min(detector[1])]
    }

    /// `q S(lambda) D(lambda)`, taken in that order, for a quadrature weight `q`.
    pub fn weight(&self, quadrature: f64, lambda_nm: f64) -> f64 {
        let source = match &self.source {
            Source::Illuminant(illuminant) => illuminant_spd(*illuminant, lambda_nm),
            Source::Solar => solar_irradiance(lambda_nm),
            Source::Blackbody(kelvin) => blackbody_spd(lambda_nm, *kelvin),
            Source::Custom(table) => table.at(lambda_nm),
        };
        let detector = match &self.detector {
            Detector::Photopic => photopic_v(lambda_nm),
            Detector::Flat => 1.0,
            Detector::Custom(table) => table.at(lambda_nm),
        };
        quadrature * source * detector
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn weight(source: Value, detector: Value) -> Weighting {
        Weighting::of(Some(&source), Some(&detector))
    }

    #[test]
    fn a_missing_or_unknown_spec_is_equal_energy_and_flat() {
        let plain = Weighting::of(None, None);
        assert_eq!(plain.weight(1.0, 550.0), 100.0);
        assert_eq!(weight(json!({}), json!({ "id": "nothing" })), plain);
        assert_eq!(
            weight(
                json!({ "id": "custom" }),
                json!({ "id": "custom", "table": [] })
            ),
            plain
        );
    }

    #[test]
    fn a_custom_table_is_sorted_read_linearly_and_zero_outside() {
        let w = weight(
            json!({ "id": "custom", "table": [[600, 4], [500, 2], [700, 0]] }),
            json!({ "id": "flat" }),
        );
        assert_eq!(w.weight(1.0, 500.0), 2.0);
        assert_eq!(w.weight(1.0, 550.0), 3.0);
        assert_eq!(w.weight(1.0, 650.0), 2.0);
        assert_eq!(w.weight(1.0, 499.0), 0.0);
        assert_eq!(w.weight(1.0, 701.0), 0.0);
    }

    #[test]
    fn a_blackbody_without_a_temperature_is_the_sun() {
        let sun = weight(json!({ "id": "blackbody" }), json!({ "id": "flat" }));
        let stated = weight(
            json!({ "id": "blackbody", "T": 5778 }),
            json!({ "id": "flat" }),
        );
        assert_eq!(sun.weight(1.0, 500.0), stated.weight(1.0, 500.0));
        assert!(sun.weight(1.0, 500.0) > 0.0);
    }

    #[test]
    fn the_weight_is_the_product_of_source_and_detector() {
        let w = weight(json!({ "id": "AM1.5G" }), json!({ "id": "photopic" }));
        assert!((w.weight(1.0, 555.0) - solar_irradiance(555.0)).abs() < 1e-15);
        assert_eq!(w.weight(1.0, 900.0), 0.0);
    }
}
