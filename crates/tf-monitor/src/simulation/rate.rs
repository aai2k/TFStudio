use serde::Deserialize;
use std::f64::consts::TAU;

/// Seeded Mulberry32. Each complete trial consumes its own stream.
pub(super) struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Self(if seed == 0 { 1 } else { seed })
    }

    fn uniform(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4294967296.0
    }

    pub(super) fn normal_pair(&mut self) -> [f64; 2] {
        let mut u = self.uniform();
        while u <= 1e-12 {
            u = self.uniform();
        }
        let mag = (-2.0 * u.ln()).sqrt();
        let angle = TAU * self.uniform();
        [mag * angle.cos(), mag * angle.sin()]
    }

    pub fn noise(&mut self, sigma: f64) -> f64 {
        if sigma > 0.0 {
            self.normal_pair()[0] * sigma
        } else {
            0.0
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Rate {
    pub mean: f64,
    pub sigma: f64,
    #[serde(rename = "corrTime")]
    pub correlation: f64,
}

impl Default for Rate {
    fn default() -> Self {
        Self {
            mean: 0.5,
            sigma: 0.0,
            correlation: 0.0,
        }
    }
}

impl Rate {
    pub(super) fn start(self, previous: Option<(f64, f64)>, time: f64, rng: &mut Rng) -> f64 {
        let rate = match previous {
            Some((previous, last_time)) if self.sigma > 0.0 && self.correlation > 0.0 => {
                let memory = (-(time - last_time).max(0.0) / self.correlation).exp();
                self.mean
                    + memory * (previous - self.mean)
                    + (1.0 - memory * memory).max(0.0).sqrt() * self.sigma * rng.normal_pair()[0]
            }
            _ => self.mean + rng.noise(self.sigma),
        };
        if rate <= 1e-6 {
            self.mean.max(1e-6)
        } else {
            rate
        }
    }
}

pub(super) struct Growth {
    pub thickness: f64,
    pub rate: f64,
    pub time: f64,
}

impl Growth {
    pub fn new(rate: f64) -> Self {
        Self {
            thickness: 0.0,
            rate,
            time: 0.0,
        }
    }

    pub fn advance(&mut self, dt: f64, rate: Rate, rng: &mut Rng) {
        if dt <= 0.0 {
            return;
        }
        let (next, area) = integral(self.rate, dt, rate, rng);
        self.thickness += area.max(0.0);
        self.rate = next;
        self.time += dt;
    }
}

// Exact joint update of the OU rate and its integral. Gillespie, Phys. Rev. E 54,
// 2084 (1996), section II. Integrating the rate keeps growth noise independent of scan spacing.
fn integral(previous: f64, dt: f64, rate: Rate, rng: &mut Rng) -> (f64, f64) {
    let Rate {
        mean,
        sigma,
        correlation: tau,
    } = rate;
    if sigma <= 0.0 || tau <= 0.0 {
        return (mean + rng.noise(sigma), mean * dt);
    }
    let departure = previous - mean;
    let one_minus_memory = -(-dt / tau).exp_m1();
    let memory = 1.0 - one_minus_memory;
    let rate_sd = sigma * (-(-2.0 * dt / tau).exp_m1()).sqrt();
    let area_sd =
        (sigma * sigma * tau * (2.0 * dt - 3.0 * tau + 4.0 * tau * memory - tau * memory * memory))
            .max(0.0)
            .sqrt();
    let covariance = sigma * sigma * tau * one_minus_memory * one_minus_memory;
    let rho = if rate_sd > 0.0 && area_sd > 0.0 {
        (covariance / (rate_sd * area_sd)).min(1.0)
    } else {
        0.0
    };
    let [first, second] = rng.normal_pair();
    let next = mean + (memory * departure + rate_sd * first);
    let area = departure * tau * one_minus_memory
        + area_sd * (rho * first + (1.0 - rho * rho).sqrt() * second);
    (next, mean * dt + area)
}
