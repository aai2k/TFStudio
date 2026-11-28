//! The spectral weights a weighted integral of T, R or A is taken with: the relative power of
//! a source and the response of a detector, as functions of wavelength.
//!
//! Only ratios matter when a source or a detector is used as a weight, so none is
//! normalized.

use crate::tables::{Illuminant, Observer, PLANCK_C2, cmf_table, illuminant_value, interpolate};
use serde::Deserialize;
use std::sync::OnceLock;

/// The wavelengths, in nm, the photopic response is defined for: 0 outside.
pub const PHOTOPIC_RANGE_NM: [f64; 2] = [380.0, 780.0];

/// The wavelengths, in nm, the solar table covers: 0 outside.
pub const SOLAR_RANGE_NM: [f64; 2] = [280.0, 2500.0];

/// The spacing of the solar table, in nm.
const SOLAR_STEP_NM: f64 = 5.0;

#[derive(Deserialize)]
struct Solar {
    am15g: Vec<[f64; 2]>,
}

fn solar() -> &'static [[f64; 2]] {
    static SOLAR: OnceLock<Solar> = OnceLock::new();
    &SOLAR
        .get_or_init(|| {
            serde_json::from_str(include_str!("../data/solar.json"))
                .expect("the embedded solar table is valid; a test reads it")
        })
        .am15g
}

/// The relative spectral power of a standard illuminant at `lambda_nm`: the CIE tables of D65
/// and D50 held at their ends outside 380 to 780 nm, illuminant A as the Planckian formula,
/// equal energy as 100.
pub fn illuminant_spd(illuminant: Illuminant, lambda_nm: f64) -> f64 {
    illuminant_value(illuminant, lambda_nm)
}

/// The photopic luminous efficiency V(lambda), the y-bar colour-matching function of the CIE
/// 1931 2 degree observer (CIE 15:2004), interpolated linearly; 0 outside 380 to 780 nm.
pub fn photopic_v(lambda_nm: f64) -> f64 {
    if !(PHOTOPIC_RANGE_NM[0]..=PHOTOPIC_RANGE_NM[1]).contains(&lambda_nm) {
        return 0.0;
    }
    interpolate(cmf_table(Observer::Two), lambda_nm, 2)
}

/// The ASTM G173-03 reference solar spectrum (AM1.5 global tilt, hemispherical, 37 degree
/// sun-facing tilt) in W/m^2/nm at `lambda_nm`, interpolated linearly between the 5 nm bins;
/// 0 outside 280 to 2500 nm. The standard spectrum for solar-control and photovoltaic
/// coatings.
pub fn solar_irradiance(lambda_nm: f64) -> f64 {
    if !(SOLAR_RANGE_NM[0]..=SOLAR_RANGE_NM[1]).contains(&lambda_nm) {
        return 0.0;
    }
    let table = solar();
    let position = (lambda_nm - SOLAR_RANGE_NM[0]) / SOLAR_STEP_NM;
    let i = position.floor();
    let t = position - i;
    let i = i as usize;
    let a = table[i][1];
    let b = table[(i + 1).min(table.len() - 1)][1];
    a * (1.0 - t) + b * t
}

/// A blackbody's relative spectral power at `lambda_nm` and `kelvin`, Planck's law with the
/// second radiation constant [`PLANCK_C2`]; 0 where the temperature is not above 0.
pub fn blackbody_spd(lambda_nm: f64, kelvin: f64) -> f64 {
    if kelvin.is_nan() || kelvin <= 0.0 {
        return 0.0;
    }
    1.0 / (lambda_nm.powi(5) * ((PLANCK_C2 / (lambda_nm * kelvin)).exp() - 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_solar_table_runs_from_280_to_2500_nm_at_5_nm() {
        let table = solar();
        assert_eq!(table.len(), 445);
        assert_eq!((table[0][0], table[444][0]), (280.0, 2500.0));
        assert!(table.windows(2).all(|w| w[1][0] - w[0][0] == 5.0));
    }

    #[test]
    fn the_solar_spectrum_is_interpolated_between_bins_and_zero_outside() {
        let table = solar();
        assert_eq!(solar_irradiance(500.0), table[44][1]);
        let middle = solar_irradiance(502.5);
        assert!((middle - 0.5 * (table[44][1] + table[45][1])).abs() < 1e-15);
        assert_eq!(solar_irradiance(2500.0), table[444][1]);
        assert_eq!(solar_irradiance(279.9), 0.0);
        assert_eq!(solar_irradiance(2500.1), 0.0);
        // Sunlight peaks in the visible, near 500 nm, at about 1.5 W/m^2/nm.
        assert!((1.3..1.7).contains(&solar_irradiance(500.0)));
    }

    #[test]
    fn the_photopic_response_is_zero_outside_the_visible_and_one_at_555_nm() {
        assert_eq!(photopic_v(555.0), 1.0);
        assert_eq!(photopic_v(379.9), 0.0);
        assert_eq!(photopic_v(780.1), 0.0);
        // V(500 nm) = 0.323 and V(510 nm) = 0.503 (CIE 1924).
        assert!((0.323..0.503).contains(&photopic_v(507.0)));
    }

    #[test]
    fn a_blackbody_peaks_where_wien_says_and_a_cold_one_gives_nothing() {
        // Wien: lambda_max T = 2.898e6 nm K, so 5778 K peaks near 502 nm.
        let at = |l| blackbody_spd(l, 5778.0);
        assert!(at(502.0) > at(450.0) && at(502.0) > at(560.0));
        assert_eq!(blackbody_spd(500.0, 0.0), 0.0);
        assert_eq!(blackbody_spd(500.0, f64::NAN), 0.0);
    }

    #[test]
    fn the_illuminants_hold_at_the_table_ends() {
        assert_eq!(
            illuminant_spd(Illuminant::D65, 300.0),
            illuminant_spd(Illuminant::D65, 380.0)
        );
        assert_eq!(illuminant_spd(Illuminant::E, 1000.0), 100.0);
    }
}
