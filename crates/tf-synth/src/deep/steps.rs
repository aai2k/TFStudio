//! Forced steps of gradual evolution (the lab's `ge.c`): every layer made thicker, and new layers at
//! the gaps, each taken to the next local minimum of the merit as its thickness grows.

use super::evaluator::Evaluator;
use super::film::{Film, Stack, insert_layer};
use super::needle::{Probe, golden_minimum};

/// A step is taken in optical thickness of lambda_min over this.
pub const STEP_PER_WAVE: f64 = 32.0;

/// A forced step: a layer thickened, or a new layer of `material` at gap `pos`.
#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    Thicken(usize),
    Insert { pos: usize, material: String },
}

/// Every layer thickened, then new layers in pool order, of a material other than both
/// neighbours. New layers go at every gap when the design is empty or the pool has more than two
/// materials; otherwise, with `outer`, only at the incident side (gap 0) and the substrate side
/// (gap N), which is the forced step.
pub fn forced_steps(layers: &[Film], pool: &[String], outer: bool) -> Vec<Step> {
    let n = layers.len();
    let mut steps: Vec<Step> = (0..n).map(Step::Thicken).collect();
    let inner = n == 0 || pool.len() > 2;
    for pos in 0..=n {
        if !inner && !(outer && (pos == 0 || pos == n)) {
            continue;
        }
        for material in pool {
            let above = pos.checked_sub(1).and_then(|i| layers.get(i));
            if above.is_some_and(|l| &l.material == material)
                || layers.get(pos).is_some_and(|l| &l.material == material)
            {
                continue;
            }
            steps.push(Step::Insert {
                pos,
                material: material.clone(),
            });
        }
    }
    steps
}

/// The step applied at `thickness` nm.
pub fn place_step(layers: &[Film], step: &Step, thickness: f64) -> Stack {
    match step {
        Step::Insert { pos, material } => insert_layer(layers, *pos, material, thickness),
        Step::Thicken(k) => layers
            .iter()
            .enumerate()
            .map(|(i, l)| Film::new(&l.material, if i == *k { thickness } else { l.thickness }))
            .collect(),
    }
}

/// A thickened layer starts from its thickness, a new layer from the floor (nm).
pub fn step_start(ev: &Evaluator, layers: &[Film], step: &Step) -> f64 {
    match step {
        Step::Thicken(k) => layers[*k].thickness,
        Step::Insert { .. } => ev.spec().floor,
    }
}

/// From `t0`, steps of lambda_min / 32 in optical thickness until the merit has fallen and turns up
/// again, then golden section on the last two steps; the lowest of the step before the rise and the
/// two golden points. Thicknesses in nm. The step is the lowest point sampled when the merit does
/// not turn up within one wave of optical thickness at the longest wavelength past `t0`, so the
/// method also runs on a merit that falls over the whole wave; None unless some point sampled is
/// below the start.
pub fn next_minimum(ev: &Evaluator, layers: &[Film], step: &Step, t0: f64) -> Option<Probe> {
    let spec = ev.spec();
    let material = match step {
        Step::Thicken(k) => layers[*k].material.as_str(),
        Step::Insert { material, .. } => material.as_str(),
    };
    let h = spec.lam_min / (STEP_PER_WAVE * spec.n(material, spec.lam_min));
    let t_max = t0 + spec.lam_max / spec.n(material, spec.lam_max);
    let mut f = |t: f64| ev.mf(&place_step(layers, step, t));
    let mut prev = Probe { t: t0, mf: f(t0) };
    let mut low = prev;
    let mut falling = false;
    let mut t = t0 + h;
    while t <= t_max {
        let mf = f(t);
        if mf < prev.mf {
            falling = true;
        } else if falling {
            return Some(golden_minimum(&mut f, t0.max(prev.t - h), t, prev));
        }
        prev = Probe { t, mf };
        if mf < low.mf {
            low = prev;
        }
        t += h;
    }
    (low.t > t0).then_some(low)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_two_material_pool_steps_only_at_the_ends_with_outer_steps() {
        let layers = vec![
            Film::new("A", 10.0),
            Film::new("B", 20.0),
            Film::new("A", 30.0),
        ];
        let steps = forced_steps(&layers, &pool(&["A", "B"]), true);
        let inserts: Vec<(usize, &str)> = steps
            .iter()
            .filter_map(|s| match s {
                Step::Insert { pos, material } => Some((*pos, material.as_str())),
                Step::Thicken(_) => None,
            })
            .collect();
        // Gap 0 takes B (the first layer is A), gap 3 takes B (the last layer is A).
        assert_eq!(inserts, vec![(0, "B"), (3, "B")]);
        assert_eq!(
            steps
                .iter()
                .filter(|s| matches!(s, Step::Thicken(_)))
                .count(),
            3
        );
    }

    #[test]
    fn a_larger_pool_steps_at_every_gap_and_an_empty_design_takes_every_material() {
        let layers = vec![Film::new("A", 10.0), Film::new("B", 20.0)];
        let steps = forced_steps(&layers, &pool(&["A", "B", "C"]), true);
        assert_eq!(steps.len(), 2 + 2 + 1 + 2);
        let empty = forced_steps(&[], &pool(&["A", "B"]), true);
        assert_eq!(empty.len(), 2);
    }

    #[test]
    fn a_step_is_placed_by_thickness() {
        let layers = vec![Film::new("A", 10.0), Film::new("B", 20.0)];
        assert_eq!(
            place_step(&layers, &Step::Thicken(1), 25.0)[1].thickness,
            25.0
        );
        let inserted = place_step(
            &layers,
            &Step::Insert {
                pos: 1,
                material: "C".into(),
            },
            5.0,
        );
        assert_eq!(inserted.len(), 3);
        assert_eq!(inserted[1], Film::new("C", 5.0));
    }
}
