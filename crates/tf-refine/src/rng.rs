//! The pseudo-random numbers of the stochastic methods: mulberry32, the generator the JavaScript
//! app seeds Differential Evolution and Simulated Annealing with, so that a run replays from its
//! seed and the same seed gives the same run in both programs.

/// A 32-bit generator with a 32-bit state (mulberry32, by Tommy Ettinger).
#[derive(Clone, Debug)]
pub struct Rng {
    state: u32,
}

impl Rng {
    /// A generator that starts from seed.
    pub fn new(seed: u32) -> Rng {
        Rng { state: seed }
    }

    /// The next number, uniform on [0, 1).
    pub fn uniform(&mut self) -> f64 {
        self.next()
    }

    /// A seed from the clock, for a run that was not given one.
    pub(crate) fn clock_seed() -> u32 {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        (now.as_secs() as u32) ^ now.subsec_nanos()
    }

    /// The next number, uniform on `[0, 1)`.
    pub(crate) fn next(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6D2B_79F5);
        let a = self.state;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    /// A standard normal number by the Box-Muller transform.
    pub(crate) fn gaussian(&mut self) -> f64 {
        let mut u = 0.0;
        let mut v = 0.0;
        while u == 0.0 {
            u = self.next();
        }
        while v == 0.0 {
            v = self.next();
        }
        (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * v).cos()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_seed_replays_the_same_numbers() {
        let mut a = Rng::new(12345);
        let mut b = Rng::new(12345);
        for _ in 0..100 {
            let x = a.next();
            assert!((0.0..1.0).contains(&x));
            assert_eq!(x, b.next());
        }
    }
}
