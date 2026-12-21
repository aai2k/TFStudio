//! Band readings on a measured spectrum. Straight segments between instrument
//! samples define the signal at the band limits and at each level crossing.
//! For the width at half peak see Macleod, Thin-Film Optical Filters, 5th ed.,
//! p. 185, discussion of Eq. (6.5).

use super::{crossing_level, level_value};
use crate::Extremum;

#[derive(Debug, PartialEq)]
pub enum SampledBandError {
    NoSamples,
    ConflictingSamples,
}

/// A measured trace clipped to the part of the requested band it covers.
pub struct SampledBand {
    points: Vec<Extremum>,
    peak: usize,
    minimum: usize,
}

fn interpolate(x: f64, x0: f64, x1: f64, y0: f64, y1: f64) -> f64 {
    let t = (x - x0) / (x1 - x0);
    y0 * (1.0 - t) + y1 * t
}

impl SampledBand {
    /// Wavelengths in ascending order, values in fractions of incident power.
    /// A band end between samples cuts their segment without extrapolation.
    pub fn new(
        nm: &[f64],
        values: &[f64],
        [low, high]: [f64; 2],
    ) -> Result<Self, SampledBandError> {
        if nm.len() != values.len() || !nm.is_sorted() || low > high {
            return Err(SampledBandError::NoSamples);
        }
        let start = nm.partition_point(|&x| x < low);
        let end = nm.partition_point(|&x| x <= high);
        if start == nm.len() || end == 0 {
            return Err(SampledBandError::NoSamples);
        }
        // Include both samples supporting each interpolated boundary. The order
        // of conflicting readings at one wavelength cannot define a crossing.
        let first = if start > 0 && nm[start] > low {
            start - 1
        } else {
            start
        };
        let last = if end < nm.len() && nm[end - 1] < high {
            end
        } else {
            end - 1
        };
        let from = nm.partition_point(|&x| x < nm[first]);
        let to = nm.partition_point(|&x| x <= nm[last]);
        if (from + 1..to).any(|i| nm[i] == nm[i - 1] && values[i] != values[i - 1]) {
            return Err(SampledBandError::ConflictingSamples);
        }
        let boundary = |x, i: usize| Extremum {
            lambda_nm: x,
            value: interpolate(x, nm[i - 1], nm[i], values[i - 1], values[i]),
        };
        let mut points = Vec::with_capacity(end - start + 2);
        if start > 0 && nm[start] > low {
            points.push(boundary(low, start));
        }
        for i in start..end {
            points.push(Extremum {
                lambda_nm: nm[i],
                value: values[i],
            });
        }
        if end < nm.len() && nm[end - 1] < high {
            points.push(boundary(high, end));
        }
        let (mut peak, mut minimum) = (0, 0);
        for (i, p) in points.iter().enumerate() {
            if p.value > points[peak].value {
                peak = i;
            }
            if p.value < points[minimum].value {
                minimum = i;
            }
        }
        Ok(Self {
            points,
            peak,
            minimum,
        })
    }

    pub fn peak(&self) -> Extremum {
        self.points[self.peak]
    }

    pub fn minimum(&self) -> Extremum {
        self.points[self.minimum]
    }

    /// Wavelength average of the measured segments, including partial ones.
    pub fn mean(&self) -> Option<f64> {
        let span = self.points.last()?.lambda_nm - self.points.first()?.lambda_nm;
        let area: f64 = self
            .points
            .windows(2)
            .map(|p| (p[1].lambda_nm - p[0].lambda_nm) * (p[0].value + p[1].value) * 0.5)
            .sum();
        (span > 0.0).then(|| area / span)
    }

    /// Level as a fraction of incident power and its nearest crossings in nm.
    pub fn crossings(
        &self,
        notch: bool,
        level: f64,
        absolute: bool,
    ) -> (f64, Option<f64>, Option<f64>) {
        let i = if notch { self.minimum } else { self.peak };
        let feature = self.points[i].value;
        let level = if absolute {
            level
        } else {
            crossing_level(Some(level))
        };
        let value = level_value(feature, notch, level, absolute);
        let past = |y| if notch { y >= value } else { y <= value };
        if past(feature) {
            return (value, None, None);
        }
        let cross = |inside: usize, outside: usize| {
            let a = self.points[inside];
            let b = self.points[outside];
            past(b.value).then(|| interpolate(value, a.value, b.value, a.lambda_nm, b.lambda_nm))
        };
        let left = (0..i).rev().find_map(|j| cross(j + 1, j));
        let right = (i + 1..self.points.len()).find_map(|j| cross(j - 1, j));
        (value, left, right)
    }

    /// The first sample of each local peak or valley, counting a flat run once.
    pub fn extrema(&self) -> Vec<(bool, Extremum)> {
        let mut found = Vec::new();
        let mut start = 0;
        for i in 1..self.points.len() {
            let p = self.points[start];
            if p.value == self.points[i].value {
                continue;
            }
            let peak = p.value > self.points[i].value;
            if start > 0 && (p.value > self.points[start - 1].value) == peak {
                found.push((peak, p));
            }
            start = i;
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_width_matches_the_fabry_perot_fringe_at_the_sampled_crossings() {
        // Macleod, 5th ed., p. 185, Eq. (6.5), F = 4. At phase π ± π/6
        // the transmission is 1/2. A first-order spacer peaks at 600 nm.
        let nm = [450., 3600. / 7., 600., 720., 900.];
        let t = nm.map(|x| 1.0 / (1.0 + 4.0 * (std::f64::consts::PI * 600.0 / x).sin().powi(2)));
        let band = SampledBand::new(&nm, &t, [450., 900.]).unwrap();
        let (_, left, right) = band.crossings(false, 0.5, false);
        assert!((left.unwrap() - 3600. / 7.).abs() < 1e-10);
        assert!((right.unwrap() - 720.).abs() < 1e-10);
    }

    #[test]
    fn notch_uses_nearest_crossings_and_counts_each_plateau_once() {
        let band = SampledBand::new(
            &[400., 410., 420., 430., 440., 450., 460.],
            &[0.4, 1., 0.2, 0.2, 1., 0.4, 1.],
            [400., 460.],
        )
        .unwrap();
        let (_, left, right) = band.crossings(true, 0.5, false);
        assert_eq!((left, right), (Some(415.), Some(435.)));
        assert_eq!(
            band.crossings(true, 0.4, true),
            (0.4, Some(417.5), Some(432.5))
        );
        assert_eq!(band.crossings(true, 0.1, true), (0.1, None, None));
        assert_eq!(
            band.extrema()
                .iter()
                .map(|(peak, p)| (*peak, p.lambda_nm))
                .collect::<Vec<_>>(),
            [(true, 410.), (false, 420.), (true, 440.), (false, 450.)]
        );
    }

    #[test]
    fn only_rejects_conflicting_repeats_that_contribute_to_the_band() {
        let x = [500., 550., 550., 550., 600., 650.];
        let y = [0., 0., 1., 0., 0., 1.];
        for limits in [[500., 600.], [560., 590.], [510., 540.]] {
            assert!(matches!(
                SampledBand::new(&x, &y, limits),
                Err(SampledBandError::ConflictingSamples)
            ));
        }
        assert!(SampledBand::new(&x, &y, [600., 650.]).is_ok());
        let band = SampledBand::new(&x, &[0., 1., 1., 1., 0., 1.], [500., 600.]).unwrap();
        assert_eq!(
            band.crossings(false, 0.5, false),
            (0.5, Some(525.), Some(575.))
        );
    }

    #[test]
    fn clips_segments_at_band_limits_without_extrapolating_missing_edges() {
        let band = |range| SampledBand::new(&[500., 520., 560.], &[0., 1., 0.], range);
        assert!(band([400., 490.]).is_err());
        assert!(band([570., 600.]).is_err());
        let clipped = band([515., 600.]).unwrap();
        assert_eq!(
            clipped.crossings(false, 0.5, false),
            (0.5, None, Some(540.))
        );
        let between = band([505., 515.]).unwrap();
        assert_eq!(between.mean(), Some(0.5));
        assert_eq!(between.minimum().value, 0.25);
        assert_eq!(between.peak().value, 0.75);
        let single = band([400., 500.]).unwrap();
        assert!(single.mean().is_none());
        assert_eq!(single.crossings(false, 0.5, false), (0., None, None));
    }
}
