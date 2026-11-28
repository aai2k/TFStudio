use super::{
    Cut, LayerRun, RunState,
    fit::Fit,
    rate::{Growth, Rate},
};
use crate::MonitorError;

pub(super) fn run_layer(
    layer: &LayerRun<'_>,
    waves: &[f64],
    state: &mut RunState<'_>,
) -> Result<Cut, MonitorError> {
    let mut growth = Growth::new(layer.initial_rate);
    let (decision, estimate) = if layer.excluded {
        let (d, time) = layer.timed_cut(growth.rate, None, &mut state.rng);
        growth.advance(time, layer.rate, &mut state.rng);
        growth.thickness = d;
        (time, layer.target)
    } else {
        scan(layer, waves, &mut growth, state)?
    };
    let cfg = state.settings;
    let jitter = state
        .rng
        .noise(cfg.sigma_thk_abs_nm + (cfg.sigma_thk_rel_pct / 100.0) * layer.target);
    let delay = state.shutter_delay();
    growth.advance(delay, layer.rate, &mut state.rng);
    Ok(Cut {
        actual: (growth.thickness + jitter).max(0.0),
        estimate,
        time: decision,
        rate: if growth.time > 0.0 {
            growth.thickness / growth.time
        } else {
            growth.rate
        },
        last_rate: growth.rate,
        elapsed: decision + delay,
    })
}

fn scan(
    layer: &LayerRun<'_>,
    waves: &[f64],
    growth: &mut Growth,
    state: &mut RunState<'_>,
) -> Result<(f64, f64), MonitorError> {
    let cfg = state.settings;
    let dt = cfg.mon.scan_interval_sec;
    let nominal = layer.rate.mean.max(1e-6);
    let max_scans = cfg.mon.scan_count(layer.target, nominal)?;
    let confirm = cfg.mon.confirm_scans.max(1);
    let (mut truth, model) = layer.optics.pair(waves)?;
    // The shortest half-wave fringe bounds the spacing of the fit grid.
    // Macleod, Thin-Film Optical Filters, 5th ed., Ch. 2, quarter- and half-wave optical thicknesses.
    let material = layer.optics.model[0].material;
    let fringe = waves
        .iter()
        .map(|&lambda| lambda / (2.0 * material.nk(lambda).complex().norm()))
        .fold(f64::INFINITY, f64::min);
    let mut fit = Fit::new(
        model,
        fringe / 8.0,
        (layer.target * 3.0).max(layer.target + 50.0),
    )?;
    let mut tracker = Tracker::new(nominal, layer.rate);
    let mut samples = Vec::new();
    let mut near = 0;
    let mut elapsed = state.elapsed;
    for k in 1..=max_scans {
        state.check_stop()?;
        let time = k as f64 * dt;
        growth.advance(dt, layer.rate, &mut state.rng);
        tracker.predict(dt);
        elapsed += dt;
        if time * nominal < cfg.fit_start_frac * layer.target {
            continue;
        }
        truth.sample(growth.thickness, &mut samples)?;
        for value in &mut samples {
            *value = state.measured(*value, elapsed);
        }
        let (thickness, variance) = fit.estimate(&samples)?;
        tracker.update(thickness, variance);
        let speed = if tracker.rate > 0.0 {
            tracker.rate
        } else {
            nominal
        };
        let wait = (layer.target - tracker.thickness) / speed;
        near = if wait <= confirm as f64 * dt {
            near + 1
        } else {
            0
        };
        if near >= confirm && wait < dt {
            let wait = wait.max(0.0);
            growth.advance(wait, layer.rate, &mut state.rng);
            return Ok((time + wait, tracker.thickness + speed * wait));
        }
    }
    Ok((max_scans as f64 * dt, tracker.thickness))
}

// Discrete two-state Kalman tracker. Its process noise uses the short-time
// diffusion of the OU rate, and each fitted thickness is weighted by its fit variance.
struct Tracker {
    thickness: f64,
    rate: f64,
    p00: f64,
    p01: f64,
    p11: f64,
    q: f64,
}

impl Tracker {
    fn new(nominal: f64, rate: Rate) -> Self {
        let q = if rate.sigma > 0.0 && rate.correlation > 0.0 {
            2.0 * rate.sigma * rate.sigma / rate.correlation
        } else {
            0.0
        };
        Self {
            thickness: 0.0,
            rate: nominal,
            p00: 0.0,
            p01: 0.0,
            p11: nominal * nominal,
            q,
        }
    }

    fn predict(&mut self, dt: f64) {
        self.thickness += self.rate * dt;
        self.p00 += 2.0 * dt * self.p01 + dt * dt * self.p11 + self.q * dt * dt * dt / 3.0;
        self.p01 += dt * self.p11 + self.q * dt * dt / 2.0;
        self.p11 += self.q * dt;
    }

    fn update(&mut self, measured: f64, variance: f64) {
        let s = self.p00 + variance;
        let k0 = self.p00 / s;
        let k1 = self.p01 / s;
        let residual = measured - self.thickness;
        self.thickness += k0 * residual;
        self.rate += k1 * residual;
        self.p11 -= k1 * self.p01;
        self.p01 *= 1.0 - k0;
        self.p00 *= 1.0 - k0;
    }
}
