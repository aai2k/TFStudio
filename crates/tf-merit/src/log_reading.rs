//! Merit rows that read transmittance or reflectance on a logarithmic scale.
//!
//! In decibels, `L = 10 log10(C)`, a loss reading negative (Macleod, Thin-Film Optical Filters
//! 5th ed., section 8.2.1). As optical density, `D = -log10(T)`, for transmittance only (ch. 5,
//! Neutral-Density Filters). The target of such a row is in the same unit as its value.

/// The unit a logarithmic row reads in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LogUnit {
    /// `10 log10(C)`.
    Decibel,
    /// `-log10(T)`.
    Density,
}

/// T or R below this reads as it, -150 dB or a density of 15. Below it a computed T or R can be
/// rounding error rather than light: past the critical angle, where T is zero, the
/// transfer-matrix arithmetic leaves about 1e-17, and read in dB that residue and its
/// derivative would steer the optimizer. The floor also gives a T or R that is exactly zero a
/// reading, which the logarithm does not. No blocking or return-loss specification comes near
/// 150 dB, so it changes no reading a specification is written against; below it the row is
/// flat.
pub const LOG_READING_FLOOR: f64 = 1e-15;

impl LogUnit {
    fn scale(self) -> f64 {
        match self {
            LogUnit::Decibel => 10.0,
            LogUnit::Density => 1.0,
        }
    }

    fn sign(self) -> f64 {
        match self {
            LogUnit::Decibel => 1.0,
            LogUnit::Density => -1.0,
        }
    }

    /// A fraction `C` (T or R, 0 to 1) read in this unit.
    pub fn value(self, fraction: f64) -> f64 {
        // `Math.max(x, floor)`: a NaN stays one.
        let held = if fraction.is_nan() {
            fraction
        } else {
            fraction.max(LOG_READING_FLOOR)
        };
        self.unclamped_value(held)
    }

    /// The logarithmic reading before applying the optimizer's numerical floor.
    pub fn unclamped_value(self, fraction: f64) -> f64 {
        self.sign() * self.scale() * fraction.log10()
    }

    /// The residual scale sigma of a row in this unit: `scale / ln 10` makes a row score
    /// `sign ln(C / C_target)`, which for a small miss is the relative miss in `C`, the number
    /// a T row gives near T = 1, so a miss by a given ratio scores the same at any level.
    pub fn sigma(self) -> f64 {
        self.scale() / std::f64::consts::LN_10
    }

    /// `d(value)/dC` over sigma at the fraction `C`: `sign / C`, so a Jacobian row is the
    /// channel's own derivative times this. Zero below the floor, where the value does not
    /// move.
    pub fn slope_over_sigma(self, fraction: f64) -> f64 {
        if fraction > LOG_READING_FLOOR {
            self.sign() / fraction
        } else {
            0.0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fraction_reads_in_decibels_and_in_density() {
        assert!((LogUnit::Decibel.value(0.1) + 10.0).abs() < 1e-13);
        assert!((LogUnit::Density.value(0.001) - 3.0).abs() < 1e-13);
        assert_eq!(LogUnit::Decibel.value(1.0), 0.0);
    }

    #[test]
    fn a_fraction_under_the_floor_reads_the_floor_and_a_nan_stays_one() {
        assert_eq!(LogUnit::Decibel.value(0.0), -150.0);
        assert_eq!(LogUnit::Density.value(1e-20), 15.0);
        assert!(LogUnit::Decibel.value(f64::NAN).is_nan());
    }

    #[test]
    fn the_slope_over_sigma_is_the_sign_over_the_fraction_and_zero_under_the_floor() {
        assert_eq!(LogUnit::Decibel.slope_over_sigma(0.25), 4.0);
        assert_eq!(LogUnit::Density.slope_over_sigma(0.25), -4.0);
        assert_eq!(LogUnit::Decibel.slope_over_sigma(1e-16), 0.0);
    }

    #[test]
    fn a_decibel_row_scores_the_log_ratio_of_its_fraction_to_its_target() {
        // value / sigma = 10 log10(C) / (10 / ln 10) = ln(C).
        let c = 0.37;
        assert!((LogUnit::Decibel.value(c) / LogUnit::Decibel.sigma() - c.ln()).abs() < 1e-13);
        assert!((LogUnit::Density.value(c) / LogUnit::Density.sigma() + c.ln()).abs() < 1e-13);
    }
}
