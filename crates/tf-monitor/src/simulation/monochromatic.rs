mod rules;

use super::{Cut, CutStrategy, LayerRun, RunState, optical::Sampler};
use crate::{Curve, Extremum, MonitorError, is_flat_curve, nearest_extremum};
use rules::{Level, Rule, Timing, Turning};

pub(super) fn run_layer(
    layer: &LayerRun<'_>,
    state: &mut RunState<'_>,
) -> Result<Cut, MonitorError> {
    let rate = layer.initial_rate;
    let nominal = layer.rate.mean.max(1e-6);
    let (d, decision) = if layer.plan.strategy == CutStrategy::Time {
        layer.timed_cut(rate, (!layer.excluded).then_some(nominal), &mut state.rng)
    } else {
        let elapsed = scan(layer, state, nominal)?;
        (rate * elapsed, elapsed)
    };
    let delay = state.shutter_delay();
    Ok(Cut {
        actual: (d + rate * delay).max(0.0),
        estimate: layer.target,
        time: decision + delay,
        rate,
        last_rate: rate,
        elapsed: decision + delay,
    })
}

fn scan(layer: &LayerRun<'_>, state: &mut RunState<'_>, nominal: f64) -> Result<f64, MonitorError> {
    let cfg = state.settings;
    let dt = cfg.mon.scan_interval_sec;
    let rate = layer.initial_rate;
    let scans = cfg.mon.scan_count(layer.target, nominal)?;
    let confirm = cfg.mon.confirm_scans.max(1);
    let (truth, model) = layer.optics.pair(&[layer.plan.lambda])?;
    let mut truth = Signal::new(truth);
    let mut curve = ModelCurve::sample(model, layer.target)?;
    let mut smoother = Average::new((confirm + 1).max(3));
    let mut rule = curve.rule(layer, dt, smoother.samples.len(), state)?;
    let mut elapsed = state.elapsed;
    for k in 1..=scans {
        state.check_stop()?;
        let t = k as f64 * dt;
        let d = rate * t;
        elapsed += dt;
        let measured = state.measured(truth.at(d)?, elapsed);
        if let Some(signal) = smoother.add(measured)
            && let Some(wait) = rule.scan(signal, d, t)
        {
            return Ok(wait);
        }
    }
    let timed =
        curve.flat || (curve.extrema.is_empty() && layer.plan.strategy == CutStrategy::Turning);
    Ok(if timed {
        layer.target / nominal
    } else {
        scans as f64 * dt
    })
}

pub(super) struct Signal {
    sampler: Sampler,
    output: Vec<f64>,
}

impl Signal {
    pub(super) fn new(sampler: Sampler) -> Self {
        Self {
            sampler,
            output: Vec::new(),
        }
    }

    pub(super) fn at(&mut self, d: f64) -> Result<f64, MonitorError> {
        self.sampler.sample(d, &mut self.output)?;
        Ok(self.output[0])
    }
}

struct Average {
    samples: Vec<f64>,
    filled: usize,
    head: usize,
}

impl Average {
    fn new(window: usize) -> Self {
        Self {
            samples: vec![0.0; window],
            filled: 0,
            head: 0,
        }
    }

    fn add(&mut self, value: f64) -> Option<f64> {
        self.samples[self.head] = value;
        self.head = (self.head + 1) % self.samples.len();
        self.filled = (self.filled + 1).min(self.samples.len());
        (self.filled == self.samples.len())
            .then(|| self.samples.iter().sum::<f64>() / self.filled as f64)
    }
}

pub(super) struct ModelCurve {
    signal: Signal,
    pub(super) extrema: Vec<Extremum>,
    pub(super) flat: bool,
    start: f64,
    target: f64,
    end: f64,
}

impl ModelCurve {
    pub(super) fn sample(sampler: Sampler, target: f64) -> Result<Self, MonitorError> {
        let mut signal = Signal::new(sampler);
        let end = (target * 2.0).max(target + 50.0);
        let d = (0..=80)
            .map(|i| (i as f64 / 80.0) * end)
            .collect::<Vec<_>>();
        let s = d
            .iter()
            .map(|&d| signal.at(d))
            .collect::<Result<Vec<_>, _>>()?;
        let curve = Curve {
            d,
            s,
            h: end / 80.0,
            d_max: end,
        };
        // Require the extremum to start on a strictly directed slope. A
        // plateau occupies at most one extremum in the termination plan.
        let extrema = curve
            .s
            .windows(3)
            .enumerate()
            .filter_map(|(i, values)| {
                let [a, b, c] = [values[0], values[1], values[2]];
                let is_max = b > a && b >= c;
                if !is_max && !(b < a && b <= c) {
                    return None;
                }
                let bend = a - 2.0 * b + c;
                let shift = if bend != 0.0 {
                    (a - c) / (2.0 * bend)
                } else {
                    0.0
                };
                Some(Extremum {
                    d: curve.d[i + 1] + shift * curve.h,
                    s: b,
                    is_max,
                    curvature: bend / curve.h.powi(2),
                })
            })
            .collect();
        Ok(Self {
            target: signal.at(target)?,
            signal,
            extrema,
            flat: is_flat_curve(&curve.s, 0.0),
            start: curve.s[0],
            end,
        })
    }

    fn rule(
        &mut self,
        layer: &LayerRun<'_>,
        dt: f64,
        window: usize,
        state: &RunState<'_>,
    ) -> Result<Rule, MonitorError> {
        let order = layer.plan.order.max(1);
        let confirm = state.settings.mon.confirm_scans.max(1);
        let timing = Timing {
            dt,
            window,
            confirm,
        };
        if layer.plan.strategy == CutStrategy::Turning {
            let extremum = if order == 1 {
                nearest_extremum(&self.extrema, layer.target)
            } else {
                self.extrema
                    .get(order - 1)
                    .or_else(|| self.extrema.last())
                    .copied()
            };
            let (d, is_max) = extremum.map_or((layer.target, self.target >= self.start), |e| {
                (e.d, e.is_max)
            });
            let noise = &state.settings.sig;
            return Ok(Rule::Turning(Turning::new(
                d,
                is_max,
                timing,
                [noise.random_pct / 100.0, noise.abs_noise_pct / 100.0],
            )));
        }
        let opening = if order == 1 {
            self.extrema.iter().rev().find(|e| e.d < layer.target)
        } else {
            self.extrema.iter().take(order - 1).last()
        };
        let (arm, dir) = opening.map_or_else(
            || (0.0, if self.target < self.start { -1.0 } else { 1.0 }),
            |e| (e.d, if e.is_max { -1.0 } else { 1.0 }),
        );
        let cross = self.branch_crossing(arm, dir, layer.target)?;
        let r = layer.initial_rate;
        let lead = (confirm as f64)
            .min((cross - arm) / (r * dt) - window as f64)
            .max(0.0);
        let t = cross / r - lead * dt;
        let mut sum = 0.0;
        for i in 0..window {
            sum += self.signal.at((r * (t - i as f64 * dt)).max(0.0))?;
        }
        Ok(Rule::Level(Level::new(
            sum / window as f64,
            dir,
            arm,
            lead * dt,
            timing,
        )))
    }

    fn branch_crossing(&mut self, arm: f64, dir: f64, target: f64) -> Result<f64, MonitorError> {
        let end = self
            .extrema
            .iter()
            .find(|e| e.d > arm)
            .map_or(self.end, |e| e.d);
        if target > arm && target <= end {
            return Ok(target);
        }
        let (mut lo, mut hi) = (arm, end);
        for _ in 0..60 {
            let mid = 0.5 * (lo + hi);
            if dir * (self.signal.at(mid)? - self.target) >= 0.0 {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        Ok(0.5 * (lo + hi))
    }
}
