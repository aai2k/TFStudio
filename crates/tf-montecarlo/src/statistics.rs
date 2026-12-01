//! The running statistics of a run: the mean and sample variance of each curve, the extremes, and
//! the counts of the specification with their Wilson interval.

use crate::request::{Environment, Request};
use crate::spec::Verdict;
use serde_json::{Value, json};
use std::sync::Arc;

/// Two-sided 95 % normal quantile, the point below which 97.5 % of a normal distribution lies.
const Z_95: f64 = 1.959_963_984_540_054;

/// The curve of one environment before any trial and the sums its trials are added to.
pub struct Spread {
    pub environment: Arc<Environment>,
    pub lambdas_nm: Vec<f64>,
    pub theory: Vec<f64>,
    mean: Vec<f64>,
    m2: Vec<f64>,
    min: Vec<f64>,
    max: Vec<f64>,
}

impl Spread {
    pub fn open(environment: Arc<Environment>, lambdas_nm: Vec<f64>, theory: Vec<f64>) -> Spread {
        let n = lambdas_nm.len();
        Spread {
            environment,
            lambdas_nm,
            theory,
            mean: vec![0.0; n],
            m2: vec![0.0; n],
            min: vec![f64::INFINITY; n],
            max: vec![f64::NEG_INFINITY; n],
        }
    }

    // One trial's curve added to the running mean, sum of squares and extremes, the trial being
    // the n-th (Welford's update).
    fn accumulate(&mut self, values: &[f64], n: usize) {
        let n = n as f64;
        for (i, &x) in values.iter().enumerate().take(self.mean.len()) {
            let d1 = x - self.mean[i];
            self.mean[i] += d1 / n;
            let d2 = x - self.mean[i];
            self.m2[i] += d1 * d2;
            if x < self.min[i] {
                self.min[i] = x;
            }
            if x > self.max[i] {
                self.max[i] = x;
            }
        }
    }

    // The curves after `n` trials: the mean, the sample standard deviation (the sum of squares
    // over n - 1, none for one trial), the corridor of `sigma` standard deviations held to 0..1,
    // and the extremes.
    fn curves(&self, n: usize, sigma: f64) -> Value {
        let count = self.mean.len();
        let stdev: Vec<f64> = self
            .m2
            .iter()
            .map(|m2| {
                if n > 1 {
                    (m2 / (n - 1) as f64).sqrt()
                } else {
                    0.0
                }
            })
            .collect();
        let lower: Vec<f64> = (0..count)
            .map(|i| (self.mean[i] - sigma * stdev[i]).max(0.0))
            .collect();
        let upper: Vec<f64> = (0..count)
            .map(|i| (self.mean[i] + sigma * stdev[i]).min(1.0))
            .collect();
        let env_lower: Vec<f64> = (0..count)
            .map(|i| {
                if n > 0 {
                    self.min[i].max(0.0)
                } else {
                    self.mean[i]
                }
            })
            .collect();
        let env_upper: Vec<f64> = (0..count)
            .map(|i| {
                if n > 0 {
                    self.max[i].min(1.0)
                } else {
                    self.mean[i]
                }
            })
            .collect();
        json!({
            "lambda": self.lambdas_nm,
            "theory": self.theory,
            "mean": self.mean,
            "stdev": stdev,
            "lower": lower,
            "upper": upper,
            "envLower": env_lower,
            "envUpper": env_upper,
        })
    }
}

/// The Wilson score interval of `pass` successes in `n` trials at 95 %, `[low, high]` as
/// fractions, none for no trials (E. B. Wilson, J. Am. Stat. Assoc. 22, 209 (1927); R. G.
/// Newcombe, Stat. Med. 17, 857 (1998), method 3):
///
/// ```text
/// centre    = (p + z^2 / 2n) / (1 + z^2 / n)
/// halfwidth = z / (1 + z^2 / n) * sqrt(p (1 - p) / n + z^2 / 4 n^2)
/// ```
pub fn wilson_interval(pass: usize, n: usize) -> Option<[f64; 2]> {
    if n == 0 {
        return None;
    }
    let n = n as f64;
    let p = pass as f64 / n;
    let z2 = Z_95 * Z_95;
    let denominator = 1.0 + z2 / n;
    let centre = (p + z2 / (2.0 * n)) / denominator;
    let half = (Z_95 / denominator) * (p * (1.0 - p) / n + z2 / (4.0 * n * n)).sqrt();
    Some([(centre - half).max(0.0), (centre + half).min(1.0)])
}

// A yield of `pass` trials passing of `evaluated` checked.
fn yield_of(pass: usize, evaluated: usize) -> Value {
    json!({
        "evaluated": evaluated,
        "passCount": pass,
        "yield": (evaluated > 0).then(|| pass as f64 / evaluated as f64),
        "yieldInterval": wilson_interval(pass, evaluated),
    })
}

/// The statistics of the trials folded in so far.
pub struct Statistics {
    pub spreads: Vec<Spread>,
    pub trials_done: usize,
    spec_pass: usize,
    spec_evaluated: usize,
    qualifier_failures: Vec<usize>,
    environment_spec: Vec<(usize, usize)>,
    pub records: Vec<Value>,
}

impl Statistics {
    pub fn open(request: &Request, spreads: Vec<Spread>) -> Statistics {
        let judged = request.environments.as_ref().map_or(0, |e| e.judged.len());
        Statistics {
            spreads,
            trials_done: 0,
            spec_pass: 0,
            spec_evaluated: 0,
            qualifier_failures: vec![0; request.options.qualifiers.len()],
            environment_spec: vec![(0, 0); judged],
            records: Vec::new(),
        }
    }

    /// One trial added: its curve in each spread, its verdict and its record. Trials are added in
    /// their order, since the running sums end a few bits apart when added in another.
    pub fn fold(&mut self, runs: &[Vec<f64>], verdict: Option<&Verdict>, record: Option<Value>) {
        self.trials_done += 1;
        for (spread, values) in self.spreads.iter_mut().zip(runs) {
            spread.accumulate(values, self.trials_done);
        }
        if let Some(verdict) = verdict {
            if verdict.counted {
                self.spec_evaluated += 1;
                if verdict.pass {
                    self.spec_pass += 1;
                }
            }
            for &index in &verdict.failed {
                if let Some(count) = self.qualifier_failures.get_mut(index) {
                    *count += 1;
                }
            }
            for (counts, pass) in self
                .environment_spec
                .iter_mut()
                .zip(verdict.environments.iter().flatten())
            {
                if let Some(pass) = pass {
                    counts.1 += 1;
                    if *pass {
                        counts.0 += 1;
                    }
                }
            }
        }
        self.records.extend(record);
    }

    fn spec_summary(&self, request: &Request) -> Value {
        let options = &request.options;
        if !(options.evaluate_spec && !options.qualifiers.is_empty()) {
            return Value::Null;
        }
        let mut summary = yield_of(self.spec_pass, self.spec_evaluated);
        summary["nTrials"] = json!(self.trials_done);
        summary["perQualifier"] = options
            .qualifiers
            .iter()
            .enumerate()
            .map(|(index, qualifier)| {
                let label = ["label", "kind"]
                    .iter()
                    .filter_map(|key| qualifier.get(key).and_then(Value::as_str))
                    .find(|text| !text.is_empty())
                    .map_or_else(|| format!("#{}", index + 1), str::to_string);
                let rate = if self.trials_done > 0 {
                    self.qualifier_failures[index] as f64 / self.trials_done as f64
                } else {
                    0.0
                };
                json!({ "label": label, "failRate": rate })
            })
            .collect();
        if let Some(environments) = &request.environments {
            summary["environments"] = environments
                .judged
                .iter()
                .zip(&self.environment_spec)
                .map(|(env, &(pass, evaluated))| {
                    let mut entry = env.listing();
                    if let (Some(entry), Some(yields)) =
                        (entry.as_object_mut(), yield_of(pass, evaluated).as_object())
                    {
                        entry.extend(yields.clone());
                    }
                    entry
                })
                .collect();
        }
        summary
    }

    /// The result of the trials so far.
    pub fn result(self, request: &Request, seed: u32, worker_limit: Option<usize>) -> Value {
        let options = &request.options;
        let curves: Vec<Value> = self
            .spreads
            .iter()
            .map(|s| s.curves(self.trials_done, options.corridor_sigma))
            .collect();
        let mut result = curves.first().cloned().unwrap_or_else(|| {
            json!({
                "lambda": [], "theory": [], "mean": [], "stdev": [], "lower": [],
                "upper": [], "envLower": [], "envUpper": []
            })
        });
        result["nTrials"] = json!(self.trials_done);
        result["char"] = json!(options.quantity.to_string());
        result["seed"] = json!(seed);
        result["settings"] = json!({
            "corridorSigma": options.corridor_sigma,
            "rmsAbsNm": options.rms_abs_nm,
            "rmsRelPct": options.rms_rel_pct,
            "rmsReN": options.rms_re_n,
            "rmsImN": options.rms_im_n,
            "distribution": options.distribution_name,
            "theta": request.params.theta_deg,
            "polarization": request.params.polarization,
        });
        if let Some(worker_limit) = worker_limit {
            result["settings"]["threads"] = json!(worker_limit);
        }
        result["spec"] = self.spec_summary(request);
        result["trials"] = if options.record_trials {
            Value::Array(self.records)
        } else {
            Value::Null
        };
        result["environments"] = match &request.environments {
            None => Value::Null,
            Some(_) => self
                .spreads
                .iter()
                .zip(&curves)
                .map(|(spread, curve)| {
                    let mut entry = spread.environment.listing();
                    if let (Some(entry), Some(curve)) = (entry.as_object_mut(), curve.as_object()) {
                        entry.extend(curve.clone());
                    }
                    entry
                })
                .collect(),
        };
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wilson_interval_stays_inside_zero_and_one_and_has_width_at_the_ends() {
        assert_eq!(wilson_interval(0, 0), None);
        // With no pass the upper end is z^2 / (n + z^2), and with every pass the lower end is
        // n / (n + z^2).
        let z2 = Z_95 * Z_95;
        let [low, high] = wilson_interval(0, 40).unwrap();
        assert!(low.abs() < 1e-15);
        assert!((high - z2 / (40.0 + z2)).abs() < 1e-12, "{high}");
        let [low, high] = wilson_interval(40, 40).unwrap();
        assert!((high - 1.0).abs() < 1e-15);
        assert!((low - 40.0 / (40.0 + z2)).abs() < 1e-12, "{low}");
    }
}
