//! Empirical estimates of the wavelength-averaged reflectance of a two-material
//! antireflection coating at normal incidence. The four indices are real constants.
//! The estimates describe optimized designs and are not rigorous lower bounds.
//!
//! The residual reflectance expression is from T. V. Amotchkina, Numerical Methods
//! and Programming 9 (2008), pp. 90-92, and the cluster model from Tikhonravov et al.,
//! Applied Optics 47 (2008), pp. C124-C130, doi:10.1364/AO.47.00C124. The two
//! expressions are combined in Thin Film Center, Antireflection Limit, p. 2,
//! Eqs. (1)-(5). The other estimate is from R. R. Willey, Practical Design and
//! Production of Optical Thin Films, 2nd ed., pp. 93-94, Eq. (2.1).

use std::f64::consts::PI;

#[derive(Clone, Copy, Debug)]
pub struct ArLimitSettings {
    pub from_nm: f64,
    pub to_nm: f64,
    pub n0: f64,
    pub ns: f64,
    pub n_low: f64,
    pub n_high: f64,
    /// Empirical ratio of first-cluster mean reflectance to its asymptote.
    pub b: f64,
    pub clusters: usize,
}

#[derive(Clone, Copy, Debug)]
pub struct ArLimitRow {
    pub cluster: usize,
    pub optical_thickness_nm: f64,
    pub amotchkina_percent: f64,
    pub willey_percent: f64,
    pub willey_extrapolated: bool,
}

#[derive(Debug)]
pub struct ArLimitEstimate {
    pub limit_percent: f64,
    pub cluster_thickness_nm: f64,
    pub rows: Vec<ArLimitRow>,
    /// At least one row is outside the ranges Willey tested.
    pub willey_extrapolated: bool,
}

impl ArLimitSettings {
    fn validate(&self) -> Result<(), String> {
        let inputs = [
            self.from_nm,
            self.to_nm,
            self.n0,
            self.ns,
            self.n_low,
            self.n_high,
            self.b,
        ];
        if !inputs.iter().all(|v| v.is_finite() && *v > 0.0) {
            return Err(
                "Band limits, refractive indices and b must be finite and positive.".into(),
            );
        }
        if self.to_nm / self.from_nm < 1.4 {
            return Err(
                "Willey's formula requires a longest-to-shortest wavelength ratio of at least 1.4."
                    .into(),
            );
        }
        if self.n_high <= self.n_low || self.n_low <= self.n0 {
            return Err("The indices must satisfy nHigh > nLow > n0.".into());
        }
        if self.b < 1.0 {
            return Err("The finite-thickness factor b must be at least one.".into());
        }
        // Same maximum number of plotted rows as the spectral analysis windows.
        if !(1..=100_000).contains(&self.clusters) {
            return Err("The number of clusters must be between 1 and 100000.".into());
        }
        Ok(())
    }

    fn amotchkina_limit(&self) -> f64 {
        let low = self.n_low / self.n0;
        let substrate = self.ns / self.n_low;
        let denominator = (low + substrate) * (1.0 + low * substrate);
        let low_term = substrate * (1.0 - low * low) / denominator;
        let substrate_term = low * (1.0 - substrate * substrate) / denominator;
        let f1 = low_term.powi(2) + substrate_term.powi(2);
        let relative_width = (self.to_nm - self.from_nm) / self.from_nm;
        let log_base = (PI / 4.0).ln() + (PI / 120.0).ln() / relative_width;
        let exponent = (1.0 - (self.n_low / self.n_high).powi(2)) / (low - 1.0).sqrt();
        100.0 * f1 * (exponent * log_base).exp()
    }
}

/// One point for each complete cluster from one to the requested count. Thickness is
/// the sum of n*d for the coating alone. Thin Film Center normalizes Willey's indices
/// by n0 when the incident index differs from unity (Antireflection Limit, p. 3).
pub fn antireflection_limit(settings: &ArLimitSettings) -> Result<ArLimitEstimate, String> {
    settings.validate()?;
    let ArLimitSettings {
        from_nm,
        to_nm,
        n0,
        n_low,
        n_high,
        b,
        clusters,
        ..
    } = *settings;
    let low = n_low / n0;
    let difference = (n_high - n_low) / n0;
    let band_ratio = to_nm / from_nm;
    let contrast = (1.0 - n_low / n_high) / (1.0 + n_low / n_high);
    let cluster_thickness_nm = to_nm * (0.5 + contrast.asin() / PI);
    let limit_percent = settings.amotchkina_limit();
    let central_nm = from_nm.sqrt() * to_nm.sqrt();
    let willey_factor = 4.378 / difference * (band_ratio - 1.4).exp_m1() * (low - 1.0).powf(3.5);
    let outside_willey = n0 != 1.0
        || !(1.4..=5.0).contains(&band_ratio)
        || !(1.1..=2.2).contains(&low)
        || !(0.4..=2.8).contains(&difference);

    let mut rows = Vec::with_capacity(clusters);
    for cluster in 1..=clusters {
        let optical_thickness_nm = cluster as f64 * cluster_thickness_nm;
        let waves = optical_thickness_nm / central_nm;
        let amotchkina_percent = limit_percent * b.powf(1.0 / cluster as f64);
        let willey_percent = willey_factor / waves.powf(0.31);
        if !optical_thickness_nm.is_finite()
            || !(0.0..=100.0).contains(&amotchkina_percent)
            || !(0.0..=100.0).contains(&willey_percent)
        {
            return Err(
                "These parameters give an empirical estimate outside the physical range.".into(),
            );
        }
        rows.push(ArLimitRow {
            cluster,
            optical_thickness_nm,
            amotchkina_percent,
            willey_percent,
            willey_extrapolated: outside_willey || !(1.0..=9.0).contains(&waves),
        });
    }
    let willey_extrapolated = rows.iter().any(|r| r.willey_extrapolated);
    Ok(ArLimitEstimate {
        limit_percent,
        cluster_thickness_nm,
        rows,
        willey_extrapolated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const REFERENCE: ArLimitSettings = ArLimitSettings {
        from_nm: 400.0,
        to_nm: 1200.0,
        n0: 1.0,
        ns: 1.52,
        n_low: 1.45,
        n_high: 2.35,
        b: 3.0,
        clusters: 10,
    };

    #[test]
    fn reproduces_all_ten_rows_of_the_reference_table() {
        // Thin Film Center, Antireflection Limit, Fig. 3, p. 5. All columns are
        // printed to four decimal places, including optical thickness in nm.
        let expected = [
            (691.3349, 1.5286, 1.1762),
            (1382.6698, 0.8825, 0.9488),
            (2074.0047, 0.7349, 0.8367),
            (2765.3396, 0.6706, 0.7653),
            (3456.6744, 0.6347, 0.7142),
            (4148.0093, 0.6119, 0.6749),
            (4839.3442, 0.5961, 0.6435),
            (5530.6791, 0.5845, 0.6174),
            (6222.0140, 0.5757, 0.5952),
            (6913.3489, 0.5687, 0.5761),
        ];
        let result = antireflection_limit(&REFERENCE).unwrap();
        assert!((result.limit_percent - 0.5095).abs() < 0.00005);
        assert_eq!(result.rows.len(), expected.len());
        for (row, (nm, a, w)) in result.rows.iter().zip(expected) {
            assert!((row.optical_thickness_nm - nm).abs() < 0.00005);
            assert!((row.amotchkina_percent - a).abs() < 0.00005);
            assert!((row.willey_percent - w).abs() < 0.00005);
        }
        assert!(result.willey_extrapolated);
        assert!(result.rows[0].willey_extrapolated);
        assert!(!result.rows[1].willey_extrapolated);
        assert!(result.rows[9].willey_extrapolated);
    }

    #[test]
    fn invalid_domains_are_reported_before_plotting() {
        for invalid in [
            ArLimitSettings {
                from_nm: f64::NAN,
                ..REFERENCE
            },
            ArLimitSettings {
                to_nm: 550.0,
                ..REFERENCE
            },
            ArLimitSettings {
                n_low: 1.0,
                ..REFERENCE
            },
            ArLimitSettings {
                n_high: 1.4,
                ..REFERENCE
            },
            ArLimitSettings {
                ns: 0.0,
                ..REFERENCE
            },
            ArLimitSettings {
                b: 0.8,
                ..REFERENCE
            },
            ArLimitSettings {
                clusters: usize::MAX,
                ..REFERENCE
            },
        ] {
            assert!(antireflection_limit(&invalid).is_err());
        }
    }
}
