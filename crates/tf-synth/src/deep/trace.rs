//! The trace and the keeper of a deep synthesis run: the merit and layer count of every design a
//! run holds, the stop rule read off them, and the best design within a layer cap. After the lab's
//! `methods.c`.

use super::film::{Film, Held, Stack};

/// Layers the stop rule looks back over.
pub const STOP_LAYERS: usize = 15;
/// The least relative gain over those layers.
pub const STOP_GAIN: f64 = 0.1;
/// The merit a run stops at (0.01 %).
pub const DEFAULT_TARGET_MF: f64 = 1e-4;

/// The merit and layer count of every design a run held, in the order it held them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Trace {
    pub points: Vec<(f64, usize)>,
}

impl Trace {
    pub fn push(&mut self, mf: f64, n: usize) {
        self.points.push((mf, n));
    }

    pub fn append(&mut self, points: &[(f64, usize)]) {
        self.points.extend_from_slice(points);
    }

    /// Enough when the best merit so far is at or below `target_mf`, or when the last
    /// [`STOP_LAYERS`] added layers lowered the best merit by less than [`STOP_GAIN`] of the best
    /// before them. Merits and layer counts only, so where it stops does not depend on the thread
    /// count.
    pub fn enough(&self, target_mf: f64) -> bool {
        let Some(&(_, n)) = self.points.last() else {
            return false;
        };
        let best = lowest(&self.points, |_| true);
        if best <= target_mf {
            return true;
        }
        let before = lowest(&self.points, |&(_, count)| count + STOP_LAYERS <= n);
        before.is_finite() && best > (1.0 - STOP_GAIN) * before
    }
}

fn lowest(points: &[(f64, usize)], keep: impl Fn(&(f64, usize)) -> bool) -> f64 {
    let mut best = f64::INFINITY;
    for p in points.iter().filter(|p| keep(p)) {
        if p.0 < best {
            best = p.0;
        }
    }
    best
}

/// The best design within a layer cap.
#[derive(Clone, Debug, PartialEq)]
pub struct Keeper {
    pub cap: usize,
    pub layers: Option<Stack>,
    pub mf: f64,
}

impl Keeper {
    pub fn new(cap: usize) -> Keeper {
        Keeper {
            cap,
            layers: None,
            mf: f64::INFINITY,
        }
    }

    /// Kept when within the cap and below the kept merit.
    pub fn offer(&mut self, mf: f64, layers: &[Film]) {
        if layers.len() <= self.cap && mf < self.mf {
            self.layers = Some(layers.to_vec());
            self.mf = mf;
        }
    }

    /// The kept design, if there is one.
    pub fn held(&self) -> Option<Held> {
        self.layers.as_ref().map(|layers| Held {
            layers: layers.clone(),
            mf: self.mf,
        })
    }
}

/// What a run records its designs to: the trace and, where there is one, the keeper.
#[derive(Clone, Debug, Default)]
pub struct Log {
    pub trace: Trace,
    pub keep: Option<Keeper>,
}

impl Log {
    /// A design held: on the trace, and offered to the keeper.
    pub fn record(&mut self, mf: f64, layers: &[Film]) {
        self.trace.push(mf, layers.len());
        if let Some(keep) = &mut self.keep {
            keep.offer(mf, layers);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stop_rule_waits_for_fifteen_layers_without_a_tenth_of_gain() {
        let mut trace = Trace::default();
        for n in 1..=3 {
            trace.push(1.0 / n as f64, n);
        }
        assert!(!trace.enough(1e-4));
        // Layers 4 to 20 gain nothing: the best before layer 20 - 15 = 5 is the best now.
        for n in 4..=20 {
            trace.push(0.5, n);
        }
        assert!(trace.enough(1e-4));
        assert!(
            Trace {
                points: vec![(5e-5, 1)]
            }
            .enough(1e-4)
        );
        assert!(!Trace::default().enough(1e-4));
    }

    #[test]
    fn the_keeper_keeps_the_lowest_merit_within_its_cap() {
        let mut keep = Keeper::new(2);
        let two = vec![Film::new("A", 1.0), Film::new("B", 2.0)];
        let three = vec![
            Film::new("A", 1.0),
            Film::new("B", 2.0),
            Film::new("A", 3.0),
        ];
        keep.offer(0.5, &three);
        assert!(keep.held().is_none());
        keep.offer(0.4, &two);
        keep.offer(0.6, &two);
        assert_eq!(keep.held().map(|h| h.mf), Some(0.4));
    }
}
