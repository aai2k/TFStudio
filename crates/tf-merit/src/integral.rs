//! The weighting-averaged value of a spectrum, as the Integral Values window gives it.
//!
//! The average of a characteristic C(lambda) over a weighting w(lambda) is
//!
//! ```text
//! C = integral C w dlambda / integral w dlambda     over the weighting's band,
//! ```
//!
//! taken by the trapezoidal rule on the spectrum's own wavelength grid, with the weighting read at
//! the ends of each piece. For the photopic weighting S(lambda) y(lambda) it is the luminous
//! factor Y/100 of Macleod, Thin-Film Optical Filters, 5th ed., Eq. (12.2). A band is integrated
//! only when it is not empty and the spectrum spans all of it.

use crate::weighting::Weighting;

/// What an average over a band is, with the band and what the spectrum spans. A value that is not
/// available is NaN, and `covered` says whether the spectrum spanned the band. The integrals the
/// average is the ratio of are left out: they are in the units of the weighting, and only the ratio
/// is a result.
#[derive(Clone, Debug, PartialEq)]
pub struct IntegralValue {
    /// The weighted average, 0 to 1 for a transmittance, reflectance or absorptance.
    pub value: f64,
    /// The lowest and highest value of the characteristic at the spectrum's wavelengths in the
    /// band, and where.
    pub min: f64,
    pub max: f64,
    pub lambda_at_min: f64,
    pub lambda_at_max: f64,
    /// The band, nm: the weighting's range cut to the band asked for.
    pub band_nm: [f64; 2],
    /// How many wavelengths of the spectrum are in the band.
    pub samples: usize,
    /// Whether the spectrum spans the band.
    pub covered: bool,
    /// The first and the last wavelength of the spectrum, nm.
    pub span_nm: [f64; 2],
}

fn unavailable(band_nm: [f64; 2], covered: bool, span_nm: [f64; 2]) -> IntegralValue {
    IntegralValue {
        value: f64::NAN,
        min: f64::NAN,
        max: f64::NAN,
        lambda_at_min: f64::NAN,
        lambda_at_max: f64::NAN,
        band_nm,
        samples: 0,
        covered,
        span_nm,
    }
}

/// The average of `values`, given at `lambdas_nm`, over `weighting`, cut to `band_nm` where one is
/// given. The band is the range the source and the detector share, narrowed by the band's finite
/// ends; one the spectrum does not span, or an empty one, has no value.
pub fn integral_value(
    lambdas_nm: &[f64],
    values: &[f64],
    weighting: &Weighting,
    band_nm: Option<[f64; 2]>,
) -> IntegralValue {
    let [mut low, mut high] = weighting.range_nm();
    if let Some([from, to]) = band_nm {
        if from.is_finite() {
            low = low.max(from);
        }
        if to.is_finite() {
            high = high.min(to);
        }
    }
    let (Some(&first), Some(&last)) = (lambdas_nm.first(), lambdas_nm.last()) else {
        return unavailable([low, high], false, [f64::NAN, f64::NAN]);
    };
    let span = [first, last];
    let empty = low.is_nan() || high.is_nan() || low >= high;
    if empty || span[0] > low || span[1] < high {
        return unavailable([low, high], false, span);
    }
    let mut numerator = 0.0;
    let mut norm = 0.0;
    for i in 1..lambdas_nm.len().min(values.len()) {
        let (left, right) = (lambdas_nm[i - 1], lambdas_nm[i]);
        let (clipped_left, clipped_right) = (left.max(low), right.min(high));
        if clipped_right <= clipped_left || right <= left {
            continue;
        }
        let width = right - left;
        let at_left = (clipped_left - left) / width;
        let at_right = (clipped_right - left) / width;
        let value_left = values[i - 1] * (1.0 - at_left) + values[i] * at_left;
        let value_right = values[i - 1] * (1.0 - at_right) + values[i] * at_right;
        let weight_left = weighting.weight(1.0, clipped_left);
        let weight_right = weighting.weight(1.0, clipped_right);
        let piece = clipped_right - clipped_left;
        numerator += 0.5 * (value_left * weight_left + value_right * weight_right) * piece;
        norm += 0.5 * (weight_left + weight_right) * piece;
    }
    let (mut min, mut max) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut lambda_at_min, mut lambda_at_max) = (f64::NAN, f64::NAN);
    let mut samples = 0;
    for (&lambda, &value) in lambdas_nm.iter().zip(values) {
        if lambda < low || lambda > high {
            continue;
        }
        if value < min {
            min = value;
            lambda_at_min = lambda;
        }
        if value > max {
            max = value;
            lambda_at_max = lambda;
        }
        samples += 1;
    }
    if samples == 0 {
        min = f64::NAN;
        max = f64::NAN;
    }
    if norm.is_nan() || norm <= 0.0 {
        return unavailable([low, high], true, span);
    }
    IntegralValue {
        value: numerator / norm,
        min,
        max,
        lambda_at_min,
        lambda_at_max,
        band_nm: [low, high],
        samples,
        covered: true,
        span_nm: span,
    }
}
