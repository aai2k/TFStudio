//! The needle machinery of the deep synthesis (the lab's `needle.c`; `giga4.c` `floor_bound`), in
//! three parts: the scan (the needle function over a window of layers and its local minima along
//! the depth), the insertion (a needle at a set or at its best thickness, the floor-thick pair, the
//! layers held at the floor) and the probe-needle cycle.
//!
//! Positions: every gap between layers and both outer interfaces, and points inside every layer
//! spaced lambda_min / 32 in optical thickness at the densest pool material. A needle of the
//! host's material, or of a neighbour's material at a gap, only changes a thickness and is not a
//! candidate; a split must leave both parts of the host at least the floor. The needle function is
//! the analytic one of `tf-merit` (dMF/dd per nm of new layer); a scan that differences rows takes
//! at most [`FD_INTRA_MAX`] points per layer.

use super::evaluator::Evaluator;
use super::film::{Film, Stack, insert_layer, not_above, not_below, remove_thin, split_layer};
use super::trace::Log;
use crate::scan::{Place, needle_profile};
use std::collections::HashMap;

/// The most candidates a scan returns.
pub const MAX_CANDIDATES: usize = 64;
/// Points inside a layer are spaced lambda_min / this in optical thickness.
pub const INTRA_PER_WAVE: f64 = 32.0;
pub const INTRA_MIN: usize = 3;
pub const INTRA_MAX: usize = 8192;
/// The most points per layer of a scan that differences.
pub const FD_INTRA_MAX: usize = 16;
/// A needle function above `-NEEDLE_TINY * mf0` is rounding.
pub const NEEDLE_TINY: f64 = 1e-12;
/// A new layer thinner than this is no layer, nm.
pub const MIN_NEW_NM: f64 = 1e-3;
/// A layer is at the floor when d <= floor * (1 + HELD_TOL).
pub const HELD_TOL: f64 = 1e-9;
pub const GOLDEN: f64 = 0.618_033_988_749_894_9;
/// The bracket width a golden section stops at, relative and nm.
pub const LINE_REL: f64 = 1e-3;
pub const LINE_ABS: f64 = 1e-6;
/// The spacers of a pair, in floors.
pub const SPACERS: [f64; 3] = [1.0, 1.5, 2.0];
/// The probe needle, nm.
pub const PROBE_NM: f64 = 1e-4;
/// A new merit counts below old * (1 - GAIN_TOL).
pub const GAIN_TOL: f64 = 1e-12;
/// The needle the finite-difference rows are differenced with, nm.
const DELTA_NM: f64 = 0.5;

/// Where a needle goes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Site {
    /// Before layer `n`; the layer count is the gap after the last layer.
    Gap(usize),
    /// Inside layer `layer`, `frac` of its thickness from its incident side.
    Inside { layer: usize, frac: f64 },
}

/// A candidate needle: a place, a material, and the needle function there.
#[derive(Clone, Debug, PartialEq)]
pub struct Needle {
    pub site: Site,
    pub material: String,
    pub p: f64,
}

/// The needle `cand` put in `thickness` nm thick.
pub fn apply_needle(layers: &[Film], cand: &Needle, thickness: f64) -> Stack {
    match cand.site {
        Site::Inside { layer, frac } => split_layer(layers, layer, frac, &cand.material, thickness),
        Site::Gap(pos) => insert_layer(layers, pos, &cand.material, thickness),
    }
}

// ── The scan ────────────────────────────────────────────────────────────────

fn densest_index(ev: &Evaluator) -> f64 {
    let spec = ev.spec();
    spec.pool
        .iter()
        .map(|id| spec.n(id, spec.lam_min))
        .fold(1.0, f64::max)
}

/// The points inside each layer. The thickest layer sets the spacing, of the window with fit and of
/// the whole design otherwise; none on an empty design, or with fit when a split (two more layers)
/// has no room.
pub fn intra_count(
    ev: &Evaluator,
    layers: &[Film],
    k0: usize,
    k1: usize,
    fit: bool,
    room: isize,
) -> usize {
    if layers.is_empty() || (fit && room < 2) {
        return 0;
    }
    let n_max = densest_index(ev);
    let span = if fit {
        &layers[k0.min(layers.len())..k1.min(layers.len())]
    } else {
        layers
    };
    let opt_max = span
        .iter()
        .fold(0.0, |m, l| f64::max(m, n_max * l.thickness));
    let n = (opt_max / (ev.spec().lam_min / INTRA_PER_WAVE)).ceil();
    let n = if n.is_nan() { INTRA_MIN as f64 } else { n };
    (n.max(INTRA_MIN as f64)).min(INTRA_MAX as f64) as usize
}

/// A scan's window and what it keeps.
#[derive(Clone, Copy, Debug)]
pub struct Window {
    pub k0: usize,
    pub k1: usize,
    /// The design has `room` more layers: none without a scan when room < 1, only gaps when < 2.
    pub fit: bool,
    pub room: isize,
    /// Only the local minima of the needle function along the depth.
    pub minima: bool,
    pub max: usize,
}

impl Window {
    /// The whole design, the best `max` needles.
    pub fn whole(layers: &[Film], max: usize) -> Window {
        Window {
            k0: 0,
            k1: layers.len(),
            fit: false,
            room: 2,
            minima: false,
            max,
        }
    }
}

/// The scanner's candidates, with the points per layer it used and the optical merit.
fn run_scan(
    ev: &Evaluator,
    layers: &[Film],
    n_intra: usize,
) -> Option<(Vec<crate::scan::Candidate>, usize, f64)> {
    let spec = ev.spec();
    let used = if spec.capped_scan {
        n_intra.min(FD_INTRA_MAX)
    } else {
        n_intra
    };
    let design = spec.design_of(layers);
    let scan = match ev.environments {
        Some(environments) => {
            let fractions: Vec<_> = (1..=used).map(|i| i as f64 / (used + 1) as f64).collect();
            let scan = tf_merit::NeedleScanSpec::for_design(
                &design, spec.side, &spec.pool, &fractions, spec.floor,
            );
            (environments.profile)(&design, &spec.rows, &scan, DELTA_NM, ev.stop)
        }
        None => needle_profile(
            &spec.rows, &design, spec.side, &spec.pool, DELTA_NM, spec.floor, used,
        ),
    }
    .ok()?;
    Some((scan.candidates, used, scan.merit))
}

fn depth_index(place: Place, n_intra: usize) -> usize {
    match place {
        Place::Gap(pos) => pos * (n_intra + 1),
        Place::Inside { layer, fraction } => {
            layer * (n_intra + 1) + (fraction * (n_intra + 1) as f64).round() as usize
        }
    }
}

/// Gaps k0..k1 whose material differs from both neighbours, splits of layers k0..k1-1 by another
/// material. The floor rule on split halves is the scanner's.
fn allowed(layers: &[Film], place: Place, material: &str, k0: usize, k1: usize) -> bool {
    match place {
        Place::Inside { layer, .. } => {
            layer >= k0 && layer < k1 && layers[layer].material != material
        }
        Place::Gap(pos) => {
            if pos < k0 || pos > k1 {
                return false;
            }
            let above = pos.checked_sub(1).and_then(|i| layers.get(i));
            let below = layers.get(pos);
            above.is_none_or(|l| l.material != material)
                && below.is_none_or(|l| l.material != material)
        }
    }
}

fn candidate_at(i: usize, n_intra: usize, material: &str, p: f64) -> Needle {
    let (k, r) = (i / (n_intra + 1), i % (n_intra + 1));
    let site = if r == 0 {
        Site::Gap(k)
    } else {
        Site::Inside {
            layer: k,
            frac: r as f64 / (n_intra + 1) as f64,
        }
    };
    Needle {
        site,
        material: material.to_string(),
        p,
    }
}

/// Depth indices 0..M-1 with the gaps first, then the points inside layers.
fn gaps_then_splits(m: usize, n_intra: usize) -> Vec<usize> {
    let gaps = (0..m).filter(|i| i % (n_intra + 1) == 0);
    let splits = (0..m).filter(|i| i % (n_intra + 1) != 0);
    gaps.chain(splits).collect()
}

/// The allowed positions below -tiny, gaps first (by gap, then pool order), then splits (by layer,
/// point, pool order).
fn below_tiny(
    pool: &[String],
    table: &HashMap<&str, Vec<f64>>,
    n_intra: usize,
    tiny: f64,
) -> Vec<Needle> {
    let m = pool
        .first()
        .and_then(|id| table.get(id.as_str()))
        .map_or(0, Vec::len);
    let mut out = Vec::new();
    for i in gaps_then_splits(m, n_intra) {
        for id in pool {
            let p = table[id.as_str()][i];
            if p < -tiny {
                out.push(candidate_at(i, n_intra, id, p));
            }
        }
    }
    out
}

fn is_depth_minimum(v: &[f64], i: usize, tiny: f64) -> bool {
    if not_below(v[i], -tiny) {
        return false;
    }
    if i > 0 && not_below(v[i], v[i - 1]) {
        return false;
    }
    i + 1 >= v.len() || v[i] <= v[i + 1]
}

/// The local minima of P along the depth, per material in pool order, then depth order: P < -tiny,
/// lower than the position above and no higher than the one below.
fn depth_minima(
    pool: &[String],
    table: &HashMap<&str, Vec<f64>>,
    n_intra: usize,
    tiny: f64,
) -> Vec<Needle> {
    let mut out = Vec::new();
    for id in pool {
        let v = &table[id.as_str()];
        for i in 0..v.len() {
            if is_depth_minimum(v, i, tiny) {
                out.push(candidate_at(i, n_intra, id, v[i]));
            }
        }
    }
    out
}

/// The most negative P first, ties in listed order.
fn best_first(cands: Vec<Needle>, max: usize) -> Vec<Needle> {
    let mut indexed: Vec<(usize, Needle)> = cands.into_iter().enumerate().collect();
    indexed.sort_by(|a, b| {
        a.1.p
            .partial_cmp(&b.1.p)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.0.cmp(&b.0))
    });
    indexed.into_iter().take(max).map(|(_, c)| c).collect()
}

/// The needle candidates at positions in the window, the most negative P first, at most
/// `window.max`; with `minima`, only the local minima of P along the depth, positions outside the
/// window counting as +infinity.
pub fn scan_window(ev: &Evaluator, layers: &[Film], window: Window) -> Vec<Needle> {
    if window.fit && window.room < 1 {
        return Vec::new();
    }
    let n_intra = intra_count(ev, layers, window.k0, window.k1, window.fit, window.room);
    let Some((candidates, used, mf0)) = run_scan(ev, layers, n_intra) else {
        return Vec::new();
    };
    let spec = ev.spec();
    let size = (layers.len() + 1) + layers.len() * used;
    let mut table: HashMap<&str, Vec<f64>> = spec
        .pool
        .iter()
        .map(|id| (id.as_str(), vec![f64::INFINITY; size]))
        .collect();
    for c in &candidates {
        let Some(row) = table.get_mut(c.material.as_str()) else {
            continue;
        };
        if allowed(layers, c.site, &c.material, window.k0, window.k1) {
            let at = depth_index(c.site, used);
            if at < size {
                row[at] = c.gradient;
            }
        }
    }
    let tiny = NEEDLE_TINY * mf0;
    let found = if window.minima {
        depth_minima(&spec.pool, &table, used, tiny)
    } else {
        below_tiny(&spec.pool, &table, used, tiny)
    };
    best_first(found, window.max)
}

// ── The insertion ───────────────────────────────────────────────────────────

/// The material of the spacer of a pair at the candidate: the host inside a layer; at a gap the
/// layer on the substrate side, or at the substrate the layer above. The stack's index 0 faces the
/// incident medium, so the substrate side of gap `pos` is layer `pos`; with `substrate_at_0` (a
/// back-side stack, index 0 at the substrate) it is layer `pos - 1`, and the substrate end is gap 0.
fn spacer_material<'a>(layers: &'a [Film], cand: &Needle, substrate_at_0: bool) -> &'a str {
    let k = match cand.site {
        Site::Inside { layer, .. } => layer,
        Site::Gap(pos) if substrate_at_0 => pos.saturating_sub(1),
        Site::Gap(pos) => pos,
    };
    &layers[k.min(layers.len() - 1)].material
}

/// At the candidate's site a floor-thick layer of its material, a spacer of `spacer_nm`, another
/// floor-thick layer of its material. None on an empty design, which has no spacer material.
pub fn apply_pair(
    layers: &[Film],
    cand: &Needle,
    spacer_nm: f64,
    floor_nm: f64,
    substrate_at_0: bool,
) -> Option<Stack> {
    if layers.is_empty() {
        return None;
    }
    let at = match cand.site {
        Site::Inside { layer, .. } => layer + 1,
        Site::Gap(pos) => pos,
    };
    let with_needle = apply_needle(layers, cand, floor_nm);
    let with_spacer = insert_layer(
        &with_needle,
        at + 1,
        spacer_material(layers, cand, substrate_at_0),
        spacer_nm,
    );
    Some(insert_layer(&with_spacer, at + 2, &cand.material, floor_nm))
}

/// The layers held at the floor, the largest dMF/dd first (the one the merit most wants thinner),
/// ties to the lower index.
pub fn floor_held(ev: &Evaluator, layers: &[Film]) -> Vec<usize> {
    let floor = ev.spec().floor;
    if not_above(floor, 0.0) || layers.is_empty() {
        return Vec::new();
    }
    let g = ev.grad(layers);
    let limit = floor * (1.0 + HELD_TOL);
    let mut held: Vec<usize> = layers
        .iter()
        .enumerate()
        .filter(|(_, l)| not_above(l.thickness, limit))
        .map(|(k, _)| k)
        .collect();
    held.sort_by(|&a, &b| {
        g[b].partial_cmp(&g[a])
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.cmp(&b))
    });
    held
}

/// One wave of optical thickness at the longest wavelength, nm, beyond which a single layer only
/// repeats itself.
pub fn thickness_cap(ev: &Evaluator, material: &str) -> f64 {
    let spec = ev.spec();
    spec.lam_max / spec.n(material, spec.lam_max)
}

/// A point of a line search: a thickness and the merit there.
#[derive(Clone, Copy, Debug)]
pub struct Probe {
    pub t: f64,
    pub mf: f64,
}

/// Golden section of `f` on [lo, hi] down to [`LINE_REL`] relative and [`LINE_ABS`] nm; the lowest
/// of `best` and the last two points.
pub fn golden_minimum(f: &mut dyn FnMut(f64) -> f64, lo: f64, hi: f64, best: Probe) -> Probe {
    let (mut a, mut c) = (lo, hi);
    let mut x1 = c - GOLDEN * (c - a);
    let mut x2 = a + GOLDEN * (c - a);
    let mut f1 = f(x1);
    let mut f2 = f(x2);
    while c - a > LINE_REL * 0.5 * (x1 + x2) + LINE_ABS {
        if f1 < f2 {
            c = x2;
            x2 = x1;
            f2 = f1;
            x1 = c - GOLDEN * (c - a);
            f1 = f(x1);
        } else {
            a = x1;
            x1 = x2;
            f1 = f2;
            x2 = a + GOLDEN * (c - a);
            f2 = f(x2);
        }
    }
    let mut out = best;
    if f1 < out.mf {
        out = Probe { t: x1, mf: f1 };
    }
    if f2 < out.mf {
        out = Probe { t: x2, mf: f2 };
    }
    out
}

/// The floor, or with no floor 1 nm halved until the layer lowers the merit below `mf0` (None when
/// none down to `min_new` does).
fn first_trial(
    f: &mut dyn FnMut(f64) -> f64,
    lo: f64,
    hi: f64,
    min_new: f64,
    mf0: f64,
) -> Option<Probe> {
    let mut t = if lo > 0.0 { lo } else { hi.min(1.0) };
    let mut mf = f(t);
    if lo > 0.0 {
        return Some(Probe { t, mf });
    }
    while not_below(mf, mf0) && t > min_new {
        t *= 0.5;
        mf = f(t);
    }
    (mf < mf0).then_some(Probe { t, mf })
}

/// Doubling from the first trial until the merit rises, so the minimum lies in [a, c.t]; b is the
/// lowest point so far.
fn bracket_up(
    f: &mut dyn FnMut(f64) -> f64,
    first: Probe,
    lo: f64,
    hi: f64,
) -> (f64, Probe, Probe) {
    let mut a = lo;
    let mut b = first;
    let t = (2.0 * b.t).min(hi);
    let mut c = Probe { t, mf: f(t) };
    while c.mf < b.mf && c.t < hi {
        a = b.t;
        b = c;
        let t = (2.0 * c.t).min(hi);
        c = Probe { t, mf: f(t) };
    }
    (a, b, c)
}

/// The thickness in [lo, hi] (nm) of the new layer that minimizes the merit, with the merit there;
/// None when no thickness tried lowers it below `mf0`.
pub fn best_thickness(
    ev: &Evaluator,
    layers: &[Film],
    cand: &Needle,
    lo: f64,
    hi: f64,
    mf0: f64,
) -> Option<Probe> {
    let mut f = |t: f64| ev.mf(&apply_needle(layers, cand, t));
    let first = first_trial(&mut f, lo, hi, MIN_NEW_NM, mf0)?;
    let (a, b, c) = bracket_up(&mut f, first, lo, hi);
    let best = if c.mf < b.mf {
        c
    } else {
        golden_minimum(&mut f, a, c.t, b)
    };
    (best.mf < mf0).then_some(best)
}

/// The candidate at its best thickness between the floor and one wave; when none lowers the merit
/// and there is a floor, at the floor, since candidates are judged after refinement. None when no
/// thickness is left.
pub fn insert_optimal(ev: &Evaluator, layers: &[Film], cand: &Needle, mf0: f64) -> Option<Stack> {
    let floor = ev.spec().floor;
    let lo = if floor > 0.0 { floor } else { 0.0 };
    let hi = thickness_cap(ev, &cand.material);
    let thickness = match best_thickness(ev, layers, cand, lo, hi, mf0) {
        Some(best) => best.t,
        None if floor > 0.0 => floor,
        None => 0.0,
    };
    (thickness > 0.0).then(|| apply_needle(layers, cand, thickness))
}

// ── The probe cycle ─────────────────────────────────────────────────────────

/// Refined; a probe that refinement did not grow past [`MIN_NEW_NM`] goes, and the rest is refined
/// again.
fn refine_probe(ev: &Evaluator, layers: &[Film]) -> super::evaluator::Refined {
    let r = ev.refine(layers);
    if !r.layers.iter().any(|l| l.thickness < MIN_NEW_NM) {
        return r;
    }
    ev.refine(&remove_thin(&r.layers, MIN_NEW_NM))
}

/// Each candidate in order inserted at the probe thickness (at least the floor) and refined; a
/// design longer than `cap` is skipped. The first that lowers `mf` by more than [`GAIN_TOL`].
pub fn probe_step(
    ev: &Evaluator,
    layers: &[Film],
    mf: f64,
    cands: &[Needle],
    cap: usize,
) -> Option<(Stack, f64)> {
    let probe = PROBE_NM.max(ev.spec().floor);
    for cand in cands {
        let trial = apply_needle(layers, cand, probe);
        if trial.len() > cap {
            continue;
        }
        let r = refine_probe(ev, &trial);
        if r.mf < mf * (1.0 - GAIN_TOL) {
            return Some((r.layers, r.mf));
        }
    }
    None
}

/// The result of a probe cycle.
#[derive(Clone, Debug)]
pub struct ProbeRun {
    pub layers: Stack,
    pub mf: f64,
}

/// Refine, then insert the first candidate among the best `tries` that gains, until a stop: the
/// layer cap, a Stop, the trace's stop rule, no candidate, or none that gains. Records every design
/// it holds to `log`.
pub fn probe_needle_run(
    ev: &Evaluator,
    layers: &[Film],
    tries: usize,
    max_layers: usize,
    log: &mut Log,
    target_mf: f64,
    stopped: &dyn Fn() -> bool,
) -> ProbeRun {
    let max = tries.clamp(1, MAX_CANDIDATES);
    let r = ev.refine(layers);
    let mut cur = (r.layers, r.mf);
    log.record(cur.1, &cur.0);
    loop {
        if cur.0.len() >= max_layers || stopped() || log.trace.enough(target_mf) {
            break;
        }
        let cands = scan_window(ev, &cur.0, Window::whole(&cur.0, max));
        let next = if cands.is_empty() {
            None
        } else {
            probe_step(ev, &cur.0, cur.1, &cands, usize::MAX)
        };
        let Some(next) = next else {
            break;
        };
        cur = next;
        log.record(cur.1, &cur.0);
    }
    ProbeRun {
        layers: cur.0,
        mf: cur.1,
    }
}
