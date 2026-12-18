//! The needle scan of a synthesis: which needle, in which place, in which material lowers the
//! merit, the thickness a chosen needle is put in at, and the forced insertions of gradual
//! evolution. See Tikhonravov, Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996),
//! and Sullivan and Dobrowolski,
//! Appl. Opt. 35, 5484 (1996).
//!
//! The scan is the analytic P-function of [`tf_merit::needle_slopes`] (the derivative of the
//! optical merit in the thickness of a needle of zero thickness), and where that does not run,
//! the finite difference of the optical merit with a needle of the step put in.

use crate::error::SynthError;
use crate::hooks::Stop;
use crate::needle::{EnvironmentNeedleProfile, INTRA_SAMPLES};
use tf_design::{Design, Layer, Side};
use tf_merit::{
    Context, NeedleScanSpec, NeedleSite, Operand, Workers, calc_omf, evaluate_in, needle_slopes,
};

/// One needle the scan offers: a place, a material and what it is predicted to do.
#[derive(Clone, Debug, PartialEq)]
pub struct Candidate {
    /// The coating the needle goes into.
    pub side: Side,
    /// The material of the needle.
    pub material: String,
    /// The gap the needle goes into, or the layer it goes inside with the fraction of the layer
    /// it splits at.
    pub site: Place,
    /// The predicted change of the optical merit for a needle of the scan's step.
    pub d_merit: f64,
    /// The slope of the optical merit in the thickness of the needle, per nm.
    pub gradient: f64,
}

/// Where a candidate goes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Place {
    /// Before the layer listed at this position; the last position is after the last layer.
    Gap(usize),
    /// Inside the layer at `layer`, at `fraction` of its thickness from the start of its listing.
    Inside { layer: usize, fraction: f64 },
}

impl Candidate {
    /// Where the candidate sits as one number: the gap, or the layer plus the fraction.
    pub fn position(&self) -> f64 {
        match self.site {
            Place::Gap(position) => position as f64,
            Place::Inside { layer, fraction } => layer as f64 + fraction,
        }
    }

    /// Whether the needle goes inside a layer.
    pub fn is_inside(&self) -> bool {
        matches!(self.site, Place::Inside { .. })
    }

    /// Whether an automatic insertion leaves the locked layers intact.
    pub(crate) fn can_insert(&self, layers: &[Layer]) -> bool {
        match self.site {
            Place::Gap(_) => true,
            Place::Inside { layer, .. } => {
                layers.get(layer).is_some_and(|l| l.locked != Some(true))
            }
        }
    }

    /// The design with the needle `thickness_nm` thick put in.
    pub fn insert(&self, design: &Design, thickness_nm: f64) -> Design {
        match self.site {
            Place::Gap(position) => {
                design.with_needle(self.side, position, &self.material, thickness_nm)
            }
            Place::Inside { layer, fraction } => {
                design.with_needle_inside(self.side, layer, fraction, &self.material, thickness_nm)
            }
        }
    }
}

/// The candidates of a scan and the optical merit of the design scanned.
#[derive(Clone, Debug)]
pub struct Scan {
    pub candidates: Vec<Candidate>,
    pub merit: f64,
}

/// The optical merit of `design` on `rows`: the merit without the thickness rows.
pub(crate) fn optical_merit(design: &Design, rows: &[Operand]) -> Result<f64, SynthError> {
    let context = Context::new(design)?;
    Ok(calc_omf(rows, &evaluate_in(&context, rows)))
}

/// The scan of `side` of `design` for needles of every material of `pool`: a needle at every gap
/// and `inner` places inside every layer, those that leave both halves at least `d_min_nm` thick.
/// Candidates inside a layer are reduced to the minima of the needle function along it
/// ([`intra_minima`]). `delta_nm` is the needle the finite difference, and the rows without an
/// exact needle slope, are differenced with.
pub(crate) fn scan_needles(
    rows: &[Operand],
    design: &Design,
    side: Side,
    pool: &[String],
    delta_nm: f64,
    d_min_nm: f64,
    inner: usize,
) -> Result<Scan, SynthError> {
    let mut scan = needle_profile(rows, design, side, pool, delta_nm, d_min_nm, inner)?;
    scan.candidates = intra_minima(scan.candidates);
    Ok(scan)
}

/// `pool` split into at most `parts` contiguous slices of near equal length, none empty.
pub(crate) fn pool_slices(pool: &[String], parts: usize) -> Vec<&[String]> {
    let size = pool.len().div_ceil(parts.max(1)).max(1);
    pool.chunks(size).collect()
}

/// [`scan_needles`] of every side of `sides` with [`INTRA_SAMPLES`] places inside each layer, the
/// pool split into `threads` slices and each side and slice scanned on a thread of its own; the
/// candidates come in the order of the sides, then of the slices. A candidate's predicted change
/// does not depend on the other materials scanned with it, so the candidates are those of one scan
/// of the whole pool, for any number of threads. Finite scans of one coating with Total
/// distribute insertion sites instead, so a small material pool can use all workers.
pub(crate) fn scan_on_threads(
    rows: &[Operand],
    design: &Design,
    sides: &[Side],
    pool: &[String],
    delta_nm: f64,
    d_min_nm: f64,
    threads: usize,
) -> Result<Vec<Candidate>, SynthError> {
    if let [side] = sides
        && !pool.is_empty()
        && !design.layers(*side).is_empty()
        && design.mf_eval_mode.as_deref() == Some("total")
    {
        let context = Context::new(design)?;
        if context.parallel_needle_sites(rows) {
            let workers = Workers::for_run(Some(threads));
            let mut candidates = Vec::new();
            // Reduce minima after joining all sites of a slice. Adjacent samples
            // of a layer can have been scored by different workers.
            for slice in pool_slices(pool, threads) {
                let spec = scan_spec(design, *side, slice, d_min_nm, INTRA_SAMPLES);
                let scan = profile(rows, &context, &spec, delta_nm, &workers)?;
                candidates.extend(intra_minima(scan.candidates));
            }
            return Ok(candidates);
        }
    }
    scan_pool(sides, pool, threads, |side, slice| {
        scan_needles(rows, design, side, slice, delta_nm, d_min_nm, INTRA_SAMPLES)
    })
}

pub(crate) struct EnvironmentScan<'a> {
    pub profile: &'a EnvironmentNeedleProfile<'a>,
    pub delta_nm: f64,
    pub d_min_nm: f64,
    pub threads: usize,
    pub stop: Stop<'a>,
}

/// Evaluate the same recipe sites and material slices under the run's environments.
pub(crate) fn scan_on_environments(
    rows: &[Operand],
    design: &Design,
    sides: &[Side],
    pool: &[String],
    setup: EnvironmentScan<'_>,
) -> Result<Vec<Candidate>, SynthError> {
    let fractions: Vec<_> = (1..=INTRA_SAMPLES)
        .map(|i| i as f64 / (INTRA_SAMPLES + 1) as f64)
        .collect();
    scan_pool(sides, pool, setup.threads, |side, slice| {
        if setup.stop.requested() {
            return Err(SynthError::Stopped);
        }
        let spec = NeedleScanSpec::for_design(design, side, slice, &fractions, setup.d_min_nm);
        let mut scan = (setup.profile)(design, rows, &spec, setup.delta_nm, setup.stop)?;
        scan.candidates = intra_minima(scan.candidates);
        Ok(scan)
    })
}

fn scan_pool(
    sides: &[Side],
    pool: &[String],
    threads: usize,
    scan: impl Fn(Side, &[String]) -> Result<Scan, SynthError> + Sync,
) -> Result<Vec<Candidate>, SynthError> {
    let slices = pool_slices(pool, threads);
    let jobs: Vec<(Side, &[String])> = sides
        .iter()
        .flat_map(|&side| slices.iter().map(move |&slice| (side, slice)))
        .collect();
    let scans = crate::parallel::map_parallel(&jobs, threads, |&(side, slice)| scan(side, slice));
    let mut candidates = Vec::new();
    for scan in scans {
        candidates.extend(scan?.candidates);
    }
    Ok(candidates)
}

/// The needle function of `side` of `design`: the predicted change of the optical merit of every
/// needle the scan tries, none left out. The same scan as [`scan_needles`], whose candidates inside
/// layers are then reduced to the minima; a window that plots the function wants all of it.
pub fn needle_profile(
    rows: &[Operand],
    design: &Design,
    side: Side,
    pool: &[String],
    delta_nm: f64,
    d_min_nm: f64,
    inner: usize,
) -> Result<Scan, SynthError> {
    let spec = scan_spec(design, side, pool, d_min_nm, inner);
    profile(
        rows,
        &Context::new(design)?,
        &spec,
        delta_nm,
        &Workers::default(),
    )
}

fn scan_spec(
    design: &Design,
    side: Side,
    pool: &[String],
    d_min_nm: f64,
    inner: usize,
) -> NeedleScanSpec {
    let fractions: Vec<f64> = (0..inner)
        .map(|i| (i + 1) as f64 / (inner + 1) as f64)
        .collect();
    NeedleScanSpec::for_design(design, side, pool, &fractions, d_min_nm)
}

fn profile(
    rows: &[Operand],
    context: &Context,
    spec: &NeedleScanSpec,
    delta_nm: f64,
    workers: &Workers,
) -> Result<Scan, SynthError> {
    let side = spec.side;
    let analytic = if context.design().layers(side).is_empty() {
        None
    } else {
        needle_slopes(context, rows, spec, delta_nm)?
    };
    let place = |site: NeedleSite| match site {
        NeedleSite::Gap(position) => Place::Gap(position),
        NeedleSite::Inside { layer, fraction } => Place::Inside {
            layer,
            fraction: spec.fractions[fraction],
        },
    };
    let (merit, gradients) = if let Some(slopes) = analytic {
        let inverse = 1.0 / (slopes.merit * slopes.weight_sum);
        (
            slopes.merit,
            slopes
                .numerators
                .into_iter()
                .map(|n| n * inverse)
                .collect::<Vec<_>>(),
        )
    } else {
        let (base, trials) = context.finite_needle_merits(rows, spec, delta_nm, workers)?;
        (
            base,
            trials
                .into_iter()
                .map(|after| (after - base) / delta_nm)
                .collect(),
        )
    };
    let candidates = spec
        .descriptors
        .iter()
        .zip(gradients)
        .map(|(descriptor, gradient)| Candidate {
            side,
            material: spec.candidates[descriptor.candidate].clone(),
            site: place(descriptor.site),
            d_merit: gradient * delta_nm,
            gradient,
        })
        .collect();
    Ok(Scan { candidates, merit })
}

/// The candidates inside layers reduced to the minima of the needle function along each layer.
///
/// The needle method puts a needle where the needle function has its minimum (Tikhonravov,
/// Trubetskov and DeBell). A scan samples the function at evenly spaced places inside every
/// layer, and with more than a few samples neighbouring places on one slope of the same minimum
/// all show up as improving, so a synthesis that refines the best few would spend its batch on
/// near copies of one insertion. Kept, per layer, material and side: each sample whose predicted
/// change is no higher than that of the samples on either side of it. Gap candidates pass
/// through unchanged, first.
pub(crate) fn intra_minima(candidates: Vec<Candidate>) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = candidates
        .iter()
        .filter(|c| !c.is_inside())
        .cloned()
        .collect();
    let mut groups: Vec<((Side, usize, String), Vec<Candidate>)> = Vec::new();
    for c in candidates.into_iter().filter(Candidate::is_inside) {
        let Place::Inside { layer, .. } = c.site else {
            continue;
        };
        let key = (c.side, layer, c.material.clone());
        match groups.iter_mut().find(|(k, _)| *k == key) {
            Some((_, members)) => members.push(c),
            None => groups.push((key, vec![c])),
        }
    }
    for (_, mut samples) in groups {
        let fraction = |c: &Candidate| match c.site {
            Place::Inside { fraction, .. } => fraction,
            Place::Gap(_) => 0.0,
        };
        samples.sort_by(|a, b| fraction(a).total_cmp(&fraction(b)));
        let d = |i: isize| {
            if i >= 0 && (i as usize) < samples.len() {
                samples[i as usize].d_merit
            } else {
                f64::INFINITY
            }
        };
        for (i, c) in samples.iter().enumerate() {
            let i = i as isize;
            if c.d_merit <= d(i - 1) && c.d_merit <= d(i + 1) {
                out.push(c.clone());
            }
        }
    }
    out
}

/// Orders improving candidates, the strongest first: by the predicted change, then position,
/// then material. A comparison that does not order two (equal, or not a number) falls to the
/// next.
pub(crate) fn order_candidates(candidates: &mut [Candidate]) {
    candidates.sort_by(|a, b| {
        let by = |x: f64, y: f64| {
            let d = x - y;
            if d.is_nan() || d == 0.0 {
                std::cmp::Ordering::Equal
            } else if d < 0.0 {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            }
        };
        by(a.d_merit, b.d_merit)
            .then_with(|| by(a.position(), b.position()))
            .then_with(|| a.material.cmp(&b.material))
    });
}

/// Drops the weak tail of an ordered queue of improving needles: those whose predicted fall is
/// under `floor` of the strongest needle's. The strongest is always kept, so the cull cannot
/// stall the growth of the stack. A floor of 0 keeps every needle.
pub(crate) fn cull_marginal(queue: Vec<Candidate>, floor: f64) -> Vec<Candidate> {
    if floor.is_nan() || floor <= 0.0 || queue.len() <= 1 {
        return queue;
    }
    let top = queue[0].d_merit.abs();
    if top.is_nan() || top <= 0.0 {
        return queue;
    }
    let level = floor * top;
    let kept: Vec<Candidate> = queue
        .iter()
        .filter(|c| c.d_merit.abs() >= level)
        .cloned()
        .collect();
    if kept.is_empty() {
        queue.into_iter().take(1).collect()
    } else {
        kept
    }
}

/// The thickness a chosen needle is put in at: a golden-section search of the optical merit over
/// `delta_nm` to a needle-scale bound (a needle is a thin perturbation, and over a wide range the
/// merit of a frozen stack is multimodal, so an unbounded search can land on a slab that ruins
/// the synthesis), kept only if it beats the thin insert. Falls back to `delta_nm` where the
/// merit cannot be computed.
pub fn optimal_needle_thickness(
    rows: &[Operand],
    design: &Design,
    candidate: &Candidate,
    delta_nm: f64,
) -> f64 {
    optimal_needle_thickness_within(rows, design, candidate, delta_nm, 500.0)
}

/// [`optimal_needle_thickness`] with a thickest needle of `max_nm`, nm, where a design has a
/// thickness limit.
pub fn optimal_needle_thickness_within(
    rows: &[Operand],
    design: &Design,
    candidate: &Candidate,
    delta_nm: f64,
    max_nm: f64,
) -> f64 {
    optimal_needle_thickness_by(delta_nm, max_nm, |d| {
        optical_merit(&candidate.insert(design, d), rows).unwrap_or(f64::INFINITY)
    })
}

/// The same needle search with a supplied optical merit in recipe thickness.
pub fn optimal_needle_thickness_by(
    delta_nm: f64,
    max_nm: f64,
    mut at: impl FnMut(f64) -> f64,
) -> f64 {
    let tolerance = 0.5;
    let upper = max_nm.min((4.0 * delta_nm).max(60.0));
    let thin = at(delta_nm);
    let phi = (5.0_f64.sqrt() - 1.0) / 2.0;
    let (mut a, mut b) = (delta_nm, upper);
    let mut c = b - phi * (b - a);
    let mut d = a + phi * (b - a);
    let (mut fc, mut fd) = (at(c), at(d));
    let mut i = 0;
    while i < 50 && (b - a) > tolerance {
        if fc < fd {
            b = d;
            d = c;
            fd = fc;
            c = b - phi * (b - a);
            fc = at(c);
        } else {
            a = c;
            c = d;
            fc = fd;
            d = a + phi * (b - a);
            fd = at(d);
        }
        i += 1;
    }
    let optimum = (a + b) / 2.0;
    if at(optimum) < thin - 1e-12 {
        optimum
    } else {
        delta_nm
    }
}

/// A forced insertion: a layer of the floor thickness at the entrance or the exit of a coating.
#[derive(Clone, Debug, PartialEq)]
pub struct Insertion {
    pub side: Side,
    pub material: String,
    /// 0, the entrance, or the number of layers, the exit.
    pub position: usize,
    /// The optical merit with the layer in.
    pub merit_after: f64,
}

/// The forced insertions of gradual evolution: a layer of `thickness_nm` at the entrance and at
/// the exit of `side` for every material of the pool, with the optical merit each gives, and the
/// optical merit of the design as it is (Sullivan and Dobrowolski 1996, the forced step; the
/// caller refines and keeps the best).
pub(crate) fn scan_insertions(
    rows: &[Operand],
    design: &Design,
    side: Side,
    pool: &[String],
    thickness_nm: f64,
) -> Result<(Vec<Insertion>, f64), SynthError> {
    scan_insertions_by(design, side, pool, thickness_nm, |candidate| {
        optical_merit(candidate, rows)
    })
}

/// Score forced entrance and exit insertions with the supplied optical objective.
pub(crate) fn scan_insertions_by(
    design: &Design,
    side: Side,
    pool: &[String],
    thickness_nm: f64,
    score: impl Fn(&Design) -> Result<f64, SynthError>,
) -> Result<(Vec<Insertion>, f64), SynthError> {
    let layers = match side {
        Side::Front => &design.front_layers,
        Side::Back => &design.back_layers,
    };
    let base = score(design)?;
    let mut out = Vec::new();
    for position in [0, layers.len()] {
        for material in pool {
            let with = design.with_needle(side, position, material, thickness_nm);
            out.push(Insertion {
                side,
                material: material.clone(),
                position,
                merit_after: score(&with)?,
            });
        }
    }
    Ok((out, base))
}

#[cfg(test)]
mod finite_tests;

#[cfg(test)]
mod tests {
    use super::*;

    fn gap(position: usize, material: &str, d_merit: f64) -> Candidate {
        Candidate {
            side: Side::Front,
            material: material.into(),
            site: Place::Gap(position),
            d_merit,
            gradient: d_merit,
        }
    }

    fn inside(layer: usize, fraction: f64, material: &str, d_merit: f64) -> Candidate {
        Candidate {
            side: Side::Front,
            material: material.into(),
            site: Place::Inside { layer, fraction },
            d_merit,
            gradient: d_merit,
        }
    }

    #[test]
    fn the_pool_is_split_into_near_equal_slices() {
        let pool: Vec<String> = ["a", "b", "c", "d", "e"].map(String::from).to_vec();
        let lengths =
            |parts| -> Vec<usize> { pool_slices(&pool, parts).iter().map(|s| s.len()).collect() };
        assert_eq!(lengths(1), [5]);
        assert_eq!(lengths(2), [3, 2]);
        assert_eq!(lengths(3), [2, 2, 1]);
        assert_eq!(lengths(16), [1, 1, 1, 1, 1]);
        assert!(pool_slices(&[], 4).is_empty());
    }

    #[test]
    fn a_scan_split_over_threads_gives_the_candidates_of_one_scan() {
        let mut design = Design::new("two sides");
        design.surface_mode = Some("both_independent".into());
        design.front_layers = vec![
            tf_design::Layer::new("builtin:TiO2", 40.0),
            tf_design::Layer::new("builtin:SiO2", 90.0),
        ];
        design.back_layers = vec![tf_design::Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            serde_json::json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        let rows = Operand::rows_of(&design);
        let pool: Vec<String> = [
            "builtin:TiO2",
            "builtin:SiO2",
            "builtin:MgF2",
            "builtin:Al2O3",
        ]
        .map(String::from)
        .to_vec();
        let sides = [Side::Front, Side::Back];
        let mut whole: Vec<Candidate> = sides
            .iter()
            .flat_map(|&side| {
                scan_needles(&rows, &design, side, &pool, 0.5, 1.0, INTRA_SAMPLES)
                    .unwrap()
                    .candidates
            })
            .collect();
        assert!(whole.len() > 20);
        assert_eq!(
            scan_on_threads(&rows, &design, &sides, &pool, 0.5, 1.0, 1).unwrap(),
            whole
        );
        order_candidates(&mut whole);
        for threads in [2, 3, 16] {
            let mut split =
                scan_on_threads(&rows, &design, &sides, &pool, 0.5, 1.0, threads).unwrap();
            order_candidates(&mut split);
            assert_eq!(split, whole, "{threads} threads");
        }
    }

    #[test]
    fn only_the_minima_along_a_layer_are_kept() {
        // Along layer 0 in TiO2 the predicted falls run -1 -3 -2 -2 -5 -4: the samples no higher
        // than both neighbours are -3 and -5.
        let samples = [-1.0, -3.0, -2.0, -2.0, -5.0, -4.0];
        let mut candidates = vec![gap(0, "TiO2", -0.5)];
        for (i, d) in samples.iter().enumerate() {
            candidates.push(inside(0, (i + 1) as f64 / 7.0, "TiO2", *d));
        }
        // Another material in the same layer is its own group.
        candidates.push(inside(0, 0.5, "SiO2", -9.0));
        let kept = intra_minima(candidates);
        let d: Vec<f64> = kept.iter().map(|c| c.d_merit).collect();
        assert_eq!(d, [-0.5, -3.0, -5.0, -9.0]);
    }

    #[test]
    fn candidates_are_ordered_by_fall_then_place_then_material() {
        let mut queue = vec![
            gap(3, "SiO2", -1.0),
            gap(1, "TiO2", -2.0),
            gap(1, "MgF2", -2.0),
            inside(0, 0.5, "TiO2", -2.0),
        ];
        order_candidates(&mut queue);
        let order: Vec<(f64, &str)> = queue
            .iter()
            .map(|c| (c.position(), c.material.as_str()))
            .collect();
        assert_eq!(
            order,
            [(0.5, "TiO2"), (1.0, "MgF2"), (1.0, "TiO2"), (3.0, "SiO2")]
        );
    }

    #[test]
    fn the_cull_keeps_the_strongest_and_drops_a_weak_tail() {
        let queue = vec![gap(0, "A", -10.0), gap(1, "A", -2.0), gap(2, "A", -0.5)];
        let kept = cull_marginal(queue.clone(), 0.1);
        assert_eq!(kept.len(), 2);
        // A floor over the strongest keeps the strongest alone.
        assert_eq!(cull_marginal(queue.clone(), 5.0).len(), 1);
        assert_eq!(cull_marginal(queue, 0.0).len(), 3);
    }
}
