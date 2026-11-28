//! The CIE standard observers and illuminants, and the lookup that samples them.
//!
//! Each table is 380 to 780 nm at 5 nm (CIE 15:2004), embedded from
//! `data/tables.json`, which `tools/reference/color.mjs` writes. Illuminant A is the
//! CIE Planckian formula (T of about 2856 K) and equal energy is 100, so neither
//! needs a table.

use serde::Deserialize;
use std::sync::OnceLock;

/// The band a colour is integrated over, in nm: where the observer tables are defined.
pub const RANGE_NM: [f64; 2] = [380.0, 780.0];

/// The spacing of the tables, in nm.
const STEP_NM: f64 = 5.0;

/// The second radiation constant, in nm K, the value ITS-90 fixes.
pub const PLANCK_C2: f64 = 1.4388e7;

/// The CIE value of the second radiation constant, in nm K, that illuminant A is defined
/// with.
const ILLUMINANT_A_C2: f64 = 1.435e7;

/// The standard observer whose colour-matching functions are used.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Observer {
    /// CIE 1931, 2 degrees.
    Two,
    /// CIE 1964, 10 degrees.
    Ten,
}

impl Observer {
    /// `2` or `10`, the names the app uses.
    pub fn name(self) -> &'static str {
        match self {
            Observer::Two => "2",
            Observer::Ten => "10",
        }
    }

    pub fn from_name(name: &str) -> Option<Observer> {
        match name {
            "2" => Some(Observer::Two),
            "10" => Some(Observer::Ten),
            _ => None,
        }
    }
}

/// The standard illuminant that weights the spectrum.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Illuminant {
    D65,
    D50,
    /// Incandescent: a Planckian radiator of about 2856 K.
    A,
    /// Equal energy.
    E,
}

impl Illuminant {
    pub fn name(self) -> &'static str {
        match self {
            Illuminant::D65 => "D65",
            Illuminant::D50 => "D50",
            Illuminant::A => "A",
            Illuminant::E => "E",
        }
    }

    pub fn from_name(name: &str) -> Option<Illuminant> {
        match name {
            "D65" => Some(Illuminant::D65),
            "D50" => Some(Illuminant::D50),
            "A" => Some(Illuminant::A),
            "E" => Some(Illuminant::E),
            _ => None,
        }
    }
}

#[derive(Deserialize)]
struct Tables {
    cmf2: Vec<[f64; 4]>,
    cmf10: Vec<[f64; 4]>,
    d65: Vec<[f64; 2]>,
    d50: Vec<[f64; 2]>,
}

fn tables() -> &'static Tables {
    static TABLES: OnceLock<Tables> = OnceLock::new();
    TABLES.get_or_init(|| {
        serde_json::from_str(include_str!("../data/tables.json"))
            .expect("the embedded CIE tables are valid; a test reads them")
    })
}

/// Rows of `[wavelength, x-bar, y-bar, z-bar]`.
pub(crate) fn cmf_table(observer: Observer) -> &'static [[f64; 4]] {
    match observer {
        Observer::Two => &tables().cmf2,
        Observer::Ten => &tables().cmf10,
    }
}

/// A table value at `lambda_nm`, interpolated linearly between its 5 nm rows and held at
/// the ends.
pub(crate) fn interpolate<const N: usize>(
    table: &[[f64; N]],
    lambda_nm: f64,
    column: usize,
) -> f64 {
    let low = table[0][0];
    let high = table[table.len() - 1][0];
    if lambda_nm <= low {
        return table[0][column];
    }
    if lambda_nm >= high {
        return table[table.len() - 1][column];
    }
    let position = (lambda_nm - low) / STEP_NM;
    let index = position.floor();
    let t = position - index;
    let i = index as usize;
    table[i][column] * (1.0 - t) + table[i + 1][column] * t
}

/// The relative spectral power of `illuminant` at `lambda_nm`: only ratios matter once
/// it is used as a weight.
pub(crate) fn illuminant_value(illuminant: Illuminant, lambda_nm: f64) -> f64 {
    match illuminant {
        Illuminant::E => 100.0,
        Illuminant::A => {
            100.0
                * (560.0 / lambda_nm).powf(5.0)
                * ((ILLUMINANT_A_C2 / (2848.0 * 560.0)).exp() - 1.0)
                / ((ILLUMINANT_A_C2 / (2848.0 * lambda_nm)).exp() - 1.0)
        }
        Illuminant::D50 => interpolate(&tables().d50, lambda_nm, 1),
        Illuminant::D65 => interpolate(&tables().d65, lambda_nm, 1),
    }
}

/// A blackbody's relative spectral power at `lambda_nm` and `kelvin` (Planck's law with
/// [`PLANCK_C2`]).
pub(crate) fn planck(lambda_nm: f64, kelvin: f64) -> f64 {
    lambda_nm.powf(-5.0) / ((PLANCK_C2 / (lambda_nm * kelvin)).exp() - 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tables_cover_the_band_at_5_nm() {
        for observer in [Observer::Two, Observer::Ten] {
            let table = cmf_table(observer);
            assert_eq!(table.len(), 81);
            assert_eq!(table[0][0], 380.0);
            assert_eq!(table[80][0], 780.0);
            assert!(table.windows(2).all(|w| w[1][0] - w[0][0] == 5.0));
        }
    }

    #[test]
    fn the_2_degree_y_bar_peaks_at_555_nm_and_is_1_at_560() {
        // CIE 15:2004: y-bar is 1 at 555 nm in the 1924 V(lambda) it follows.
        let table = cmf_table(Observer::Two);
        let at = |lambda: f64| interpolate(table, lambda, 2);
        assert_eq!(at(555.0), 1.0);
        assert!(at(550.0) < 1.0 && at(560.0) < 1.0);
    }

    #[test]
    fn interpolation_is_linear_between_rows_and_held_outside() {
        let table = [[380.0, 1.0], [385.0, 3.0]];
        assert_eq!(interpolate(&table, 382.5, 1), 2.0);
        assert_eq!(interpolate(&table, 300.0, 1), 1.0);
        assert_eq!(interpolate(&table, 900.0, 1), 3.0);
    }

    #[test]
    fn the_illuminants_are_the_cie_ones() {
        // D65 and D50 are normalised to 100 at 560 nm and 560 nm.
        assert_eq!(illuminant_value(Illuminant::D65, 560.0), 100.0);
        assert!((illuminant_value(Illuminant::D50, 560.0) - 100.0).abs() < 1e-12);
        assert_eq!(illuminant_value(Illuminant::E, 450.0), 100.0);
        // A is 100 at 560 nm by its definition.
        assert!((illuminant_value(Illuminant::A, 560.0) - 100.0).abs() < 1e-9);
        // A is a warm source: far more red than blue.
        assert!(
            illuminant_value(Illuminant::A, 700.0) > 5.0 * illuminant_value(Illuminant::A, 420.0)
        );
    }

    #[test]
    fn names_round_trip() {
        for o in [Observer::Two, Observer::Ten] {
            assert_eq!(Observer::from_name(o.name()), Some(o));
        }
        for i in [
            Illuminant::D65,
            Illuminant::D50,
            Illuminant::A,
            Illuminant::E,
        ] {
            assert_eq!(Illuminant::from_name(i.name()), Some(i));
        }
        assert_eq!(Observer::from_name("5"), None);
        assert_eq!(Illuminant::from_name("F2"), None);
    }
}
