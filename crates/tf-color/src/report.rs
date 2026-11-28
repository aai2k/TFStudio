//! The colour of a spectral response in every space at once.

use crate::cct::{Cct, correlated_color_temperature};
use crate::locus::{Dominant, dominant_wavelength};
use crate::spaces::{
    HunterLab, Lab, Luv, Uv1960, UvPrime, Xy, Xyz, chromaticity_xy, hunter_lab, lab, luv,
    tristimulus, uv_1960, uv_prime, white_point,
};
use crate::srgb::xyz_to_srgb;
use crate::tables::{Illuminant, Observer};

/// The colour of one spectral response.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ColorReport {
    pub xyz: Xyz,
    pub xy: Xy,
    /// The reference white, a response of 1 on the same grid.
    pub white: Xyz,
    pub white_xy: Xy,
    pub lab: Lab,
    pub luv: Luv,
    pub hunter: HunterLab,
    pub uv_prime: UvPrime,
    pub uv_1960: Uv1960,
    pub dominant: Dominant,
    pub cct: Cct,
}

impl ColorReport {
    /// The sRGB swatch of the colour, 0 to 255 per channel; see [`xyz_to_srgb`] for `fit`.
    pub fn swatch(&self, fit: bool) -> [u8; 3] {
        xyz_to_srgb(self.xyz, self.white, fit)
    }
}

/// The colour report of a spectral response: `lambda_nm` ascending, in nm, and `values`
/// the reflectance or transmittance there as a fraction. The reference white is
/// integrated on the response's own grid, so a response of 1 is the white. CCT and Duv
/// come from the 2 degree chromaticity whatever the observer, since CIE 15:2004 defines
/// correlated colour temperature on the 1931 2 degree observer.
pub fn color_report(
    lambda_nm: &[f64],
    values: &[f64],
    observer: Observer,
    illuminant: Illuminant,
) -> ColorReport {
    let xyz = tristimulus(lambda_nm, values, observer, illuminant);
    let white = white_point(lambda_nm, observer, illuminant);
    let xy = chromaticity_xy(xyz);
    let white_xy = chromaticity_xy(white);
    let xy_2 = match observer {
        Observer::Two => xy,
        Observer::Ten => chromaticity_xy(tristimulus(lambda_nm, values, Observer::Two, illuminant)),
    };
    ColorReport {
        xyz,
        xy,
        white,
        white_xy,
        lab: lab(xyz, white),
        luv: luv(xyz, white),
        hunter: hunter_lab(xyz, white),
        uv_prime: uv_prime(xyz),
        uv_1960: uv_1960(xyz),
        dominant: dominant_wavelength(xy, white_xy, observer),
        cct: correlated_color_temperature(xy_2, Observer::Two),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grid() -> Vec<f64> {
        (0..=80).map(|i| 380.0 + 5.0 * f64::from(i)).collect()
    }

    #[test]
    fn a_response_of_one_is_the_white() {
        let lambda = grid();
        let report = color_report(
            &lambda,
            &vec![1.0; lambda.len()],
            Observer::Two,
            Illuminant::D65,
        );
        assert_eq!(report.xyz, report.white);
        assert!((report.lab.l - 100.0).abs() < 1e-12);
        assert!(report.lab.chroma < 1e-9);
        assert_eq!(report.swatch(false), [255, 255, 255]);
    }

    #[test]
    fn a_red_filter_reads_red() {
        let lambda = grid();
        let values: Vec<f64> = lambda
            .iter()
            .map(|&l| if l > 600.0 { 0.9 } else { 0.02 })
            .collect();
        let report = color_report(&lambda, &values, Observer::Two, Illuminant::D65);
        let [r, g, b] = report.swatch(true);
        assert!(r > g && r > b, "{r} {g} {b}");
        let dominant = report.dominant.dominant_nm.expect("a dominant wavelength");
        assert!((590.0..640.0).contains(&dominant), "{dominant}");
        assert!(report.lab.a > 20.0);
    }

    #[test]
    fn cct_comes_from_the_2_degree_observer_whatever_the_row() {
        let lambda = grid();
        let values = vec![0.5; lambda.len()];
        let ten = color_report(&lambda, &values, Observer::Ten, Illuminant::A);
        let two = color_report(&lambda, &values, Observer::Two, Illuminant::A);
        // A grey under A has the 2 degree CCT of A, near 2856 K, with either observer.
        assert_eq!(ten.cct, two.cct);
        assert!((two.cct.cct_k - 2856.0).abs() < 30.0, "{}", two.cct.cct_k);
    }
}
