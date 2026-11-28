use super::optical::Sampler;
use crate::MonitorError;

const FIT_TOL_NM: f64 = 0.01;

// Scan the entire feasible interval for a fringe, then refine the best grid
// point within its two adjacent samples. The sampled lower stack is reused.
pub(super) struct Fit {
    model: Sampler,
    max_thickness: f64,
    step: f64,
    grid: Vec<Vec<f64>>,
    scratch: Vec<f64>,
}

impl Fit {
    pub fn new(mut model: Sampler, step: f64, max_thickness: f64) -> Result<Self, MonitorError> {
        let count = ((max_thickness / step).ceil() as usize).max(2);
        if count > 20_000 {
            return Err(MonitorError::Settings(
                "The broadband thickness fit exceeds 20,000 grid intervals".into(),
            ));
        }
        let h = max_thickness / count as f64;
        let mut grid = Vec::with_capacity(count + 1);
        for i in 0..=count {
            let mut sample = Vec::new();
            model.sample(i as f64 * h, &mut sample)?;
            grid.push(sample);
        }
        Ok(Self {
            model,
            max_thickness,
            step,
            grid,
            scratch: Vec::new(),
        })
    }

    pub fn estimate(&mut self, measured: &[f64]) -> Result<(f64, f64), MonitorError> {
        let (best, min) =
            self.grid
                .iter()
                .enumerate()
                .fold((0, f64::INFINITY), |best, (i, sample)| {
                    let error = sse(sample, measured);
                    if error < best.1 { (i, error) } else { best }
                });
        let last = self.grid.len() - 1;
        let h = self.max_thickness / last as f64;
        let lo = best.saturating_sub(1) as f64 * h;
        let hi = (best + 1).min(last) as f64 * h;
        let d = minimize(lo, hi, best as f64 * h, min, |d| {
            self.model.sample(d, &mut self.scratch)?;
            Ok(sse(&self.scratch, measured))
        })?;
        let variance = self.variance(d, measured)?;
        Ok((d, variance))
    }

    fn variance(&mut self, d: f64, measured: &[f64]) -> Result<f64, MonitorError> {
        let offset = self.step / 4.0;
        let lo = (d - offset).max(0.0);
        let hi = d + offset;
        let mut lower = Vec::new();
        self.model.sample(lo, &mut lower)?;
        self.model.sample(hi, &mut self.scratch)?;
        let jj: f64 = self
            .scratch
            .iter()
            .zip(&lower)
            .map(|(&a, &b)| ((a - b) / (hi - lo)).powi(2))
            .sum();
        self.model.sample(d, &mut self.scratch)?;
        let residual_variance = sse(&self.scratch, measured) / (measured.len() - 1).max(1) as f64;
        let variance = if jj > 0.0 {
            residual_variance / jj
        } else {
            f64::INFINITY
        };
        Ok((FIT_TOL_NM * FIT_TOL_NM / 12.0).max(variance))
    }
}

fn sse(model: &[f64], measured: &[f64]) -> f64 {
    model
        .iter()
        .zip(measured)
        .map(|(&a, &b)| (b - a).powi(2))
        .sum()
}

fn minimize(
    mut lo: f64,
    mut hi: f64,
    mut x: f64,
    mut fx: f64,
    mut f: impl FnMut(f64) -> Result<f64, MonitorError>,
) -> Result<f64, MonitorError> {
    let ratio = (3.0 - 5.0_f64.sqrt()) / 2.0;
    while hi - lo > FIT_TOL_NM {
        let u = if x - lo > hi - x {
            x - ratio * (x - lo)
        } else {
            x + ratio * (hi - x)
        };
        let fu = f(u)?;
        if fu < fx {
            if u < x {
                hi = x;
            } else {
                lo = x;
            }
            x = u;
            fx = fu;
        } else if u < x {
            lo = u;
        } else {
            hi = u;
        }
    }
    Ok(x)
}
