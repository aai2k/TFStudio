use super::{CutStrategy, Materials, MonitorRow, SimulationSettings, witness};
use super::{
    monochromatic::{ModelCurve, Signal},
    optical::{Film, Optics},
    rate::Rng,
};
use crate::{
    MonitorError, Strategy, auto_strategy, is_flat_curve, nearest_extremum, quarter_wave,
    scan_extrema, signal::sample_curve, signal_error_of, termination_error,
};
use std::collections::BTreeMap;
use tf_design::Design;

/// Propose a monochromatic termination plan in the design's layer order.
/// A full search ranks wavelength and rule by the modeled thickness error.
pub fn monitor_plan(
    design: &Design,
    cfg: &SimulationSettings,
    full_search: bool,
) -> Result<Vec<MonitorRow>, MonitorError> {
    let reference = design.reference_wavelength_nm.unwrap_or(550.0);
    let materials = Materials::new(design, cfg, &mut Rng::new(cfg.seed))?;
    let chip = witness(design, cfg, &materials);
    let films = materials.films();
    let thicks: Vec<_> = design
        .front_layers
        .iter()
        .map(|l| l.thickness_nm.unwrap_or(0.0))
        .collect();
    let band = [reference * 0.7, reference * 1.3];
    thicks
        .iter()
        .enumerate()
        .map(|(i, &d)| {
            let layer = PlanLayer {
                chip: &chip,
                films: &films.model[i..],
                below: &thicks[i + 1..],
                d,
                reference,
                band,
            };
            let (lambda, strategy) = if d <= 0.0 {
                (reference, CutStrategy::Time)
            } else if full_search {
                layer.most_precise([
                    cfg.sig.random_pct.max(0.0) / 100.0,
                    cfg.sig.abs_noise_pct.max(0.0) / 100.0,
                ])?
            } else {
                layer.standard()?
            };
            Ok(MonitorRow {
                lambda,
                strategy,
                ..MonitorRow::default()
            })
        })
        .collect()
}

struct PlanLayer<'a> {
    chip: &'a Optics<'a>,
    films: &'a [Film<'a>],
    below: &'a [f64],
    d: f64,
    reference: f64,
    band: [f64; 2],
}

impl PlanLayer<'_> {
    fn standard(&self) -> Result<(f64, CutStrategy), MonitorError> {
        use CutStrategy::{Level, Time, Turning};
        let lambda = self.reference;
        let Some((mut signal, qw)) = self.signal(lambda, self.below)? else {
            return Ok((lambda, Time));
        };
        let curve = sample_curve(self.d, qw, false, |d| signal.at(d))?;
        if is_flat_curve(&curve.s, 0.0) {
            return Ok((lambda, Time));
        }
        let near_quarter_wave =
            auto_strategy(self.d, self.films[0].material, lambda) == Strategy::Turning;
        if near_quarter_wave {
            let turns_at_cut = nearest_extremum(&scan_extrema(&curve), self.d)
                .is_some_and(|e| (e.d - self.d).abs() < 0.06 * qw);
            return Ok((lambda, if turns_at_cut { Turning } else { Level }));
        }
        Ok(self
            .find_turning_wave()?
            .map_or((lambda, Level), |wave| (wave, Turning)))
    }

    fn signal(&self, lambda: f64, below: &[f64]) -> Result<Option<(Signal, f64)>, MonitorError> {
        match self.chip.build(&[lambda], self.films, below) {
            Ok(sampler) => Ok(Some((Signal::new(sampler), self.qw(lambda)?))),
            Err(MonitorError::NoIndex { .. }) => Ok(None),
            Err(error) => Err(error),
        }
    }

    fn qw(&self, lambda: f64) -> Result<f64, MonitorError> {
        quarter_wave(self.films[0].material, self.films[0].id, lambda)
    }

    fn find_turning_wave(&self) -> Result<Option<f64>, MonitorError> {
        let [lo, hi] = self.band.map(|x| x.round() as i64);
        let mut grid: Vec<_> = (lo..=hi).step_by(6).collect();
        if grid.last() != Some(&hi) {
            grid.push(hi);
        }
        let mut tried = BTreeMap::new();
        let mut offset = |lambda: i64| -> Result<f64, MonitorError> {
            if let Some(&value) = tried.get(&lambda) {
                return Ok(value);
            }
            let value = self.turning_offset(lambda as f64)?;
            tried.insert(lambda, value);
            Ok(value)
        };
        let values = grid
            .iter()
            .map(|&x| offset(x))
            .collect::<Result<Vec<_>, _>>()?;
        let mut minima: Vec<usize> = (0..values.len())
            .filter(|&i| {
                let v = values[i];
                v.is_finite()
                    && (i == 0 || values[i - 1] >= v)
                    && (i + 1 == values.len() || values[i + 1] >= v)
            })
            .collect();
        minima.sort_by(|&a, &b| values[a].total_cmp(&values[b]));
        for i in minima.into_iter().take(4) {
            for x in (grid[i] - 5).max(lo)..(grid[i] + 6).min(hi) {
                offset(x)?;
            }
        }
        let best = tried
            .into_iter()
            .filter(|(_, off)| off.is_finite())
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(lambda, off)| (lambda as f64, off));
        let Some((lambda, offset)) = best else {
            return Ok(None);
        };
        Ok((offset <= 0.06 * self.qw(lambda)?).then_some(lambda))
    }

    fn turning_offset(&self, lambda: f64) -> Result<f64, MonitorError> {
        let sampler = match self.chip.build(&[lambda], self.films, self.below) {
            Ok(value) => value,
            Err(MonitorError::NoIndex { .. }) => return Ok(f64::INFINITY),
            Err(e) => return Err(e),
        };
        let curve = ModelCurve::sample(sampler, self.d)?;
        Ok(if curve.flat {
            f64::INFINITY
        } else {
            nearest_extremum(&curve.extrema, self.d).map_or(f64::INFINITY, |e| (e.d - self.d).abs())
        })
    }

    fn most_precise(&self, noise: [f64; 2]) -> Result<(f64, CutStrategy), MonitorError> {
        let [lo, hi] = self.band;
        let mut best = (self.reference, CutStrategy::Time, 0.03 * self.d);
        let candidates = (0..25).map(|i| (lo + i as f64 * (hi - lo) / 24.0).round());
        for (index, lambda) in std::iter::once(self.reference)
            .chain(candidates)
            .enumerate()
        {
            let Some((mut signal, qw)) = self.signal(lambda, self.below)? else {
                continue;
            };
            let curve = sample_curve(self.d, qw, true, |d| signal.at(d))?;
            let cutoff = signal.at(self.d)?;
            let uncertainty = signal_error_of(noise[0], noise[1], cutoff);
            let turning = nearest_extremum(&scan_extrema(&curve), self.d);
            let detection = termination_error(Strategy::Turning, uncertainty, 0.0, turning)
                .unwrap_or(f64::INFINITY);
            let off = turning.map_or(f64::INFINITY, |e| (e.d - self.d).abs());
            if index == 0 && off <= qw / 8.0 && detection <= qw / 4.0 {
                return Ok((lambda, CutStrategy::Turning));
            }
            let level = self.level_error(lambda, &mut signal, noise, uncertainty)?;
            let turning = off + detection;
            let candidate = if turning <= level {
                (lambda, CutStrategy::Turning, turning)
            } else {
                (lambda, CutStrategy::Level, level)
            };
            if candidate.2 < best.2 {
                best = candidate;
            }
        }
        Ok((best.0, best.1))
    }

    fn level_error(
        &self,
        lambda: f64,
        signal: &mut Signal,
        noise: [f64; 2],
        uncertainty: f64,
    ) -> Result<f64, MonitorError> {
        for scale in [1.0, 1.02, 0.98] {
            let below = self.below.iter().map(|&d| d * scale).collect::<Vec<_>>();
            let Some((mut branch, qw)) = self.signal(lambda, &below)? else {
                return Ok(self.d);
            };
            let curve = sample_curve(self.d, qw, true, |d| branch.at(d))?;
            let cut = branch.at(self.d)?;
            let open = scan_extrema(&curve)
                .into_iter()
                .rev()
                .find(|e| e.d < self.d)
                .map_or(curve.s[0], |e| e.s);
            if (cut - open).abs() < 5.0 * signal_error_of(noise[0], noise[1], cut) {
                return Ok(self.d);
            }
        }
        let step = 0.02_f64.max(0.002 * self.d);
        let slope =
            (signal.at(self.d + step)? - signal.at((self.d - step).max(0.0))?) / (2.0 * step);
        Ok(termination_error(Strategy::Level, uncertainty, slope, None).unwrap_or(f64::INFINITY))
    }
}
