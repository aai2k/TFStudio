pub(super) enum Rule {
    Turning(Turning),
    Level(Level),
}

impl Rule {
    pub fn scan(&mut self, signal: f64, d: f64, t: f64) -> Option<f64> {
        match self {
            Self::Turning(rule) => rule.scan(signal, d, t),
            Self::Level(rule) => rule.scan(signal, d, t),
        }
    }
}

#[derive(Clone, Copy)]
pub(super) struct Timing {
    pub dt: f64,
    pub window: usize,
    pub confirm: usize,
}

// The reversal rule follows the signal in a window around the predicted
// extremum. Macleod, Thin-Film Optical Filters, 5th ed., Ch. 13, Optical
// Monitoring Techniques and Eqs. 13.1–13.3.
pub(super) struct Turning {
    at: f64,
    direction: f64,
    dt: f64,
    window: f64,
    confirm: usize,
    noise: [f64; 2],
    extreme: Option<f64>,
    reversal: usize,
    forecasts: usize,
    hist: [f64; 3],
    count: usize,
}

impl Turning {
    pub fn new(at: f64, is_max: bool, timing: Timing, noise: [f64; 2]) -> Self {
        Self {
            at,
            direction: if is_max { 1.0 } else { -1.0 },
            dt: timing.dt,
            window: timing.window as f64,
            confirm: timing.confirm,
            noise,
            extreme: None,
            reversal: 0,
            forecasts: 0,
            hist: [0.0; 3],
            count: 0,
        }
    }

    fn scan(&mut self, value: f64, d: f64, t: f64) -> Option<f64> {
        self.hist.rotate_left(1);
        self.hist[2] = value;
        self.count = (self.count + 1).min(3);
        let signed = self.direction * value;
        let noise = self.noise[0] * value.abs() + self.noise[1];
        let margin = 2e-4_f64.max(3.0 * (noise / self.window.sqrt()));
        if self.in_window(d) && self.extreme.is_none_or(|best| signed > best + margin) {
            self.extreme = Some(signed);
        }
        let armed = d >= 0.9 * self.at;
        let reversed = armed && self.extreme.is_some_and(|best| best - signed > margin);
        self.reversal = if reversed { self.reversal + 1 } else { 0 };
        if self.reversal >= self.confirm {
            return Some(t);
        }
        self.forecast(t, d, armed, noise)
    }

    fn in_window(&self, d: f64) -> bool {
        d >= 0.8 * self.at && d <= 1.15 * self.at
    }

    // Fit the last three readings and add back the mean filter's time lag.
    fn forecast(&mut self, time: f64, thickness: f64, armed: bool, noise: f64) -> Option<f64> {
        let [s0, s1, s2] = self.hist;
        let bend = s2 - 2.0 * s1 + s0;
        if self.count < 3
            || !armed
            || self.direction * bend >= 0.0
            || bend.abs() <= 6.0 * noise.max(1e-12) / self.window
        {
            self.forecasts = 0;
            return None;
        }
        self.forecasts += 1;
        let slope = (3.0 * s2 - 4.0 * s1 + s0) / 2.0;
        let lag = 0.5 * (self.window - 1.0) * self.dt;
        let vertex = time - lag - (slope / bend) * self.dt;
        (self.forecasts >= self.confirm
            && vertex < time + self.dt
            && self.in_window(thickness / time * vertex))
        .then_some(time.max(vertex))
    }
}

pub(super) struct Level {
    level: f64,
    dir: f64,
    arm: f64,
    dt: f64,
    lead: f64,
    confirm: usize,
    previous: Option<f64>,
    crossing: Option<f64>,
    observed: usize,
}

impl Level {
    pub fn new(level: f64, dir: f64, arm: f64, lead: f64, timing: Timing) -> Self {
        Self {
            level,
            dir,
            arm,
            dt: timing.dt,
            lead,
            confirm: timing.confirm,
            previous: None,
            crossing: None,
            observed: 0,
        }
    }

    fn scan(&mut self, value: f64, d: f64, t: f64) -> Option<f64> {
        let diff = value - self.level;
        if let Some(prev) = self.previous
            && self.crossing.is_none()
            && d >= self.arm
            && self.dir * prev < 0.0
            && self.dir * diff >= 0.0
        {
            self.crossing = Some(t - self.dt * diff / (diff - prev));
        }
        self.previous = Some(diff);
        let crossing = self.crossing?;
        self.observed += 1;
        (self.observed >= self.confirm).then_some(t.max(crossing + self.lead))
    }
}
