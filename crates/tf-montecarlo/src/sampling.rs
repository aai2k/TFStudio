//! One random deviation from the run's stream: Gaussian, uniform within a hard bound, or a
//! Gaussian clipped at three sigma.

use std::f64::consts::PI;
use tf_refine::Rng;

/// The shape of the deviations a run draws. The level set for an error is read as the standard
/// deviation (Gaussian), as a hard bound (uniform) or as three standard deviations (truncated).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Distribution {
    Gaussian,
    Uniform,
    Truncated,
}

impl Distribution {
    /// `uniform` and `truncated` by name; any other name is the Gaussian.
    pub fn parse(name: &str) -> Distribution {
        match name {
            "uniform" => Distribution::Uniform,
            "truncated" => Distribution::Truncated,
            _ => Distribution::Gaussian,
        }
    }
}

/// Two independent standard normal numbers by the Box-Muller transform, from two uniforms of the
/// stream, the first kept above 1e-12 so its logarithm is finite.
fn gauss2(rng: &mut Rng) -> [f64; 2] {
    let mut u1 = rng.uniform();
    while u1 <= 1e-12 {
        u1 = rng.uniform();
    }
    let u2 = rng.uniform();
    let magnitude = (-2.0 * u1.ln()).sqrt();
    let angle = 2.0 * PI * u2;
    [magnitude * angle.cos(), magnitude * angle.sin()]
}

/// One deviation of size `level` (a standard deviation, a bound or a third of a bound, by the
/// distribution). A level that is not positive gives no deviation and takes nothing from the
/// stream. The truncated draw repeats until the number is within three sigma, at most 50 times,
/// and then holds it at the bound.
pub fn sample_deviation(level: f64, distribution: Distribution, rng: &mut Rng) -> f64 {
    if level.is_nan() || level <= 0.0 {
        return 0.0;
    }
    match distribution {
        Distribution::Uniform => (rng.uniform() * 2.0 - 1.0) * level,
        Distribution::Truncated => {
            let sigma = level / 3.0;
            let mut g = gauss2(rng)[0];
            let mut tries = 0;
            while g.abs() > 3.0 && tries < 50 {
                g = gauss2(rng)[0];
                tries += 1;
            }
            if g.abs() > 3.0 {
                g = if g > 0.0 { 3.0 } else { -3.0 };
            }
            g * sigma
        }
        Distribution::Gaussian => gauss2(rng)[0] * level,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_that_is_not_positive_takes_nothing_from_the_stream() {
        let mut a = Rng::new(5);
        let mut b = Rng::new(5);
        assert_eq!(sample_deviation(0.0, Distribution::Gaussian, &mut a), 0.0);
        assert_eq!(sample_deviation(-1.0, Distribution::Uniform, &mut a), 0.0);
        assert_eq!(
            sample_deviation(f64::NAN, Distribution::Truncated, &mut a),
            0.0
        );
        assert_eq!(a.uniform(), b.uniform());
    }

    #[test]
    fn a_uniform_draw_and_a_truncated_draw_stay_within_the_bound() {
        let mut rng = Rng::new(7);
        for _ in 0..2000 {
            assert!(sample_deviation(2.0, Distribution::Uniform, &mut rng).abs() <= 2.0);
            assert!(sample_deviation(2.0, Distribution::Truncated, &mut rng).abs() <= 2.0);
        }
    }

    #[test]
    fn a_gaussian_draw_has_the_level_for_its_standard_deviation() {
        let mut rng = Rng::new(11);
        let draws: Vec<f64> = (0..20000)
            .map(|_| sample_deviation(0.5, Distribution::Gaussian, &mut rng))
            .collect();
        let mean = draws.iter().sum::<f64>() / draws.len() as f64;
        let variance =
            draws.iter().map(|d| (d - mean).powi(2)).sum::<f64>() / (draws.len() - 1) as f64;
        assert!(mean.abs() < 0.02);
        assert!((variance.sqrt() - 0.5).abs() < 0.02);
    }
}
