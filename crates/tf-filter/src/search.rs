//! The global integer search: a discrete minimisation of the embedded merit over the layer count
//! of each mirror and the order of each spacer, seeded from the prototype.
//!
//! Coordinate descent with a neighbourhood of one and two on each variable, the compound and
//! joint moves that trade a spacer against its mirrors, and a multistart of perturbed seeds that
//! surfaces several near-optimal candidates. Both vectors are indexed from the substrate.
//!
//! The moves follow Macleod, Thin-Film Optical Filters, 5th ed., Eq. 8.24 and 8.25 (p. 266): a
//! cavity's half-width is the mirror transmittance factor `(nL/nH)^2x` over `m + nL/(nH - nL)`, so
//! raising a spacer order by one at constant half-width asks the mirrors on its two sides for
//! `ln((m + 1 + c)/(m + c)) / (2 ln(nL/nH))` fewer pairs, `c = nL/(nH - nL)`.

use crate::error::FilterError;
use crate::family::{MIRROR_MAX, MIRROR_MIN, ORDER_MAX, ORDER_MIN};
use crate::materials::Materials;
use crate::merit::{MeritParts, merit_parts};
use crate::prototype::{
    apply_symmetry, build_layers, js_round, layer_count, qw_thickness, structure_thickness,
};
use crate::target::Target;
use std::sync::atomic::{AtomicBool, Ordering};
use tf_refine::Rng;

/// A structure with its merit.
#[derive(Clone, Debug, PartialEq)]
pub struct Candidate {
    pub mirrors: Vec<i64>,
    pub spacers: Vec<i64>,
    /// What the search sorts on.
    pub mf: f64,
    pub mf0: f64,
    pub mf_tilt: Option<f64>,
    pub layers: usize,
    pub thickness_nm: f64,
    /// The step-4 prototype itself, which the list always keeps.
    pub is_seed: bool,
}

/// What a search is asked for.
pub struct SearchRequest<'a> {
    pub materials: &'a Materials,
    pub target: &'a Target,
    pub cavities: usize,
    pub seed_mirror: f64,
    pub seed_spacer: f64,
    /// A per-mirror seed vector, which overrides `seed_mirror` when it has N+1 entries.
    pub seed_mirrors: Option<Vec<i64>>,
    pub sym_mirrors: bool,
    pub sym_cavities: bool,
    pub restarts: usize,
    /// Seeds the multistart so a run is reproducible; none draws one from the clock.
    pub rng_seed: Option<u32>,
}

/// The search's working state: the clamps, the evaluator and the thicknesses of a quarter wave.
struct Context<'a> {
    request: &'a SearchRequest<'a>,
    n_h: f64,
    n_l: f64,
    d_h: f64,
    d_l: f64,
    tilted: bool,
}

fn clamp_mirror(g: i64) -> i64 {
    g.clamp(MIRROR_MIN, MIRROR_MAX)
}

fn clamp_order(s: i64) -> i64 {
    s.clamp(ORDER_MIN, ORDER_MAX)
}

/// Accepts a neighbour only when it improves the merit by more than round-off.
fn better(m2: f64, mf: f64) -> bool {
    m2 < mf - 1e-12
}

impl Context<'_> {
    /// The embedded merit and its parts of a structure under the symmetry settings.
    fn parts_of(&self, mirrors: &[i64], spacers: &[i64]) -> Result<MeritParts, FilterError> {
        let r = self.request;
        let (m, s) = apply_symmetry(mirrors, spacers, r.sym_mirrors, r.sym_cavities);
        let layers = build_layers(self.n_h, self.n_l, r.target.lambda0_nm, &m, &s)?;
        merit_parts(&layers, r.target, r.materials, r.target.lambda0_nm)
    }

    fn mf_of(&self, mirrors: &[i64], spacers: &[i64]) -> Result<f64, FilterError> {
        Ok(self.parts_of(mirrors, spacers)?.mf)
    }

    /// A candidate record from a structure without descending. A caller that holds the merit passes
    /// it; with the tilt off the merit is its normal part and the structure is not evaluated again.
    fn candidate(
        &self,
        mirrors: &[i64],
        spacers: &[i64],
        known_mf: Option<f64>,
        is_seed: bool,
    ) -> Result<Candidate, FilterError> {
        let r = self.request;
        let (m, s) = apply_symmetry(mirrors, spacers, r.sym_mirrors, r.sym_cavities);
        let parts = match known_mf {
            Some(mf) if !self.tilted => MeritParts {
                mf,
                mf0: mf,
                mf_tilt: None,
            },
            _ => self.parts_of(mirrors, spacers)?,
        };
        Ok(Candidate {
            layers: layer_count(&m, &s),
            thickness_nm: structure_thickness(&m, &s, self.d_h, self.d_l),
            mirrors: m,
            spacers: s,
            mf: parts.mf,
            mf0: parts.mf0,
            mf_tilt: parts.mf_tilt,
            is_seed,
        })
    }
}

/// A structure and its merit, moved by the descent's sweeps.
struct State {
    mirrors: Vec<i64>,
    spacers: Vec<i64>,
    mf: f64,
    improved: bool,
}

/// One mirror-vector sweep: try +1, -1, +2, -2 on each mirror.
fn improve_mirrors(mut state: State, ctx: &Context<'_>) -> Result<State, FilterError> {
    state.improved = false;
    for i in 0..state.mirrors.len() {
        if ctx.request.sym_mirrors && i > state.mirrors.len() / 2 {
            continue;
        }
        for delta in [1, -1, 2, -2] {
            let mut cand = state.mirrors.clone();
            cand[i] = clamp_mirror(cand[i] + delta);
            if cand[i] == state.mirrors[i] {
                continue;
            }
            let m2 = ctx.mf_of(&cand, &state.spacers)?;
            if better(m2, state.mf) {
                state.mirrors = cand;
                state.mf = m2;
                state.improved = true;
            }
        }
    }
    Ok(state)
}

/// One spacer-vector sweep: try +1, -1, +2, -2 on each spacer order.
fn improve_spacers(mut state: State, ctx: &Context<'_>) -> Result<State, FilterError> {
    state.improved = false;
    for i in 0..state.spacers.len() {
        if ctx.request.sym_cavities && i > state.spacers.len() / 2 {
            continue;
        }
        for delta in [1, -1, 2, -2] {
            let mut cand = state.spacers.clone();
            cand[i] = clamp_order(cand[i] + delta);
            if cand[i] == state.spacers[i] {
                continue;
            }
            let m2 = ctx.mf_of(&state.mirrors, &cand)?;
            if better(m2, state.mf) {
                state.spacers = cand;
                state.mf = m2;
                state.improved = true;
            }
        }
    }
    Ok(state)
}

/// The compound move: one spacer by one or two orders either way, both adjacent mirrors by one or
/// two layers the other way. Stepping one side alone was tried and gave worse designs in more
/// time. The neighbour, or none when the clamps leave it in place.
fn compound_neighbour(
    mirrors: &[i64],
    spacers: &[i64],
    i: usize,
    delta: i64,
    step: i64,
) -> Option<(Vec<i64>, Vec<i64>)> {
    let mut spa = spacers.to_vec();
    spa[i] = clamp_order(spa[i] + delta);
    let mut mir = mirrors.to_vec();
    for s in [i, i + 1] {
        mir[s] = clamp_mirror(mir[s] - delta.signum() * step);
    }
    let moved = spa[i] != spacers[i] && (mir[i] != mirrors[i] || mir[i + 1] != mirrors[i + 1]);
    moved.then_some((mir, spa))
}

/// One compound sweep over every spacer.
fn improve_compound(mut state: State, ctx: &Context<'_>) -> Result<State, FilterError> {
    state.improved = false;
    for i in 0..state.spacers.len() {
        if ctx.request.sym_cavities && i > state.spacers.len() / 2 {
            continue;
        }
        // The move steps mirrors i and i + 1 together, so both have to sit in the half symmetry keeps.
        if ctx.request.sym_mirrors && 2 * (i + 1) > state.mirrors.len() - 1 {
            continue;
        }
        for delta in [1, -1, 2, -2] {
            for step in [1, 2] {
                let Some((mir, spa)) =
                    compound_neighbour(&state.mirrors, &state.spacers, i, delta, step)
                else {
                    continue;
                };
                let m2 = ctx.mf_of(&mir, &spa)?;
                if better(m2, state.mf) {
                    state.mirrors = mir;
                    state.spacers = spa;
                    state.mf = m2;
                    state.improved = true;
                }
            }
        }
    }
    Ok(state)
}

/// The joint move: every spacer one order up or down together, the inner mirrors one layer the
/// other way. The two outer mirrors stay: they set the match to the substrate and the incident
/// medium (Thelen's condition), not a cavity's width.
fn improve_joint(mut state: State, ctx: &Context<'_>) -> Result<State, FilterError> {
    state.improved = false;
    let last = state.mirrors.len() - 1;
    for delta in [1, -1] {
        let spa: Vec<i64> = state
            .spacers
            .iter()
            .map(|&s| clamp_order(s + delta))
            .collect();
        if spa.iter().zip(&state.spacers).all(|(a, b)| a == b) {
            continue;
        }
        let mir: Vec<i64> = state
            .mirrors
            .iter()
            .enumerate()
            .map(|(i, &g)| {
                if i == 0 || i == last {
                    g
                } else {
                    clamp_mirror(g - delta)
                }
            })
            .collect();
        let m2 = ctx.mf_of(&mir, &spa)?;
        if better(m2, state.mf) {
            state.mirrors = mir;
            state.spacers = spa;
            state.mf = m2;
            state.improved = true;
        }
    }
    Ok(state)
}

/// Coordinate descent from a starting vector to a local minimum of the merit, the four sweeps in
/// turn until none improves or the iteration guard trips. The +-1 mirror move is what lets the
/// descent change a mirror's parity, and so the material of the spacers beside it. `stop` ends it
/// early with what it has.
fn descend(
    mirrors0: &[i64],
    spacers0: &[i64],
    ctx: &Context<'_>,
    stop: &AtomicBool,
) -> Result<Candidate, FilterError> {
    let mirrors: Vec<i64> = mirrors0.iter().map(|&g| clamp_mirror(g)).collect();
    let spacers: Vec<i64> = spacers0.iter().map(|&s| clamp_order(s)).collect();
    let mf = ctx.mf_of(&mirrors, &spacers)?;
    let mut state = State {
        mirrors,
        spacers,
        mf,
        improved: true,
    };
    let mut guard = 0;
    while state.improved && guard < 200 && !stop.load(Ordering::Relaxed) {
        guard += 1;
        state.improved = false;
        let mut any = false;
        for sweep in [
            improve_mirrors,
            improve_spacers,
            improve_compound,
            improve_joint,
        ] {
            state = sweep(state, ctx)?;
            any |= state.improved;
        }
        state.improved = any;
    }
    ctx.candidate(&state.mirrors, &state.spacers, Some(state.mf), false)
}

/// The candidates found so far, sorted by merit, and which structures are in the list already.
struct Recorder {
    candidates: Vec<Candidate>,
    iteration: usize,
}

impl Recorder {
    /// Adds a candidate not in the list yet, keeps the list sorted by merit (stably), and reports.
    fn record(
        &mut self,
        c: Candidate,
        advance: bool,
        on_progress: &mut dyn FnMut(&[Candidate], usize),
    ) {
        if advance {
            self.iteration += 1;
        }
        let known = self
            .candidates
            .iter()
            .any(|k| k.mirrors == c.mirrors && k.spacers == c.spacers);
        if !known {
            self.candidates.push(c);
            self.candidates
                .sort_by(|a, b| a.mf.partial_cmp(&b.mf).unwrap_or(std::cmp::Ordering::Equal));
        }
        on_progress(&self.candidates, self.iteration);
    }
}

/// The global integer search. The raw step-4 prototype is always kept as a candidate, so the list
/// can never hold only lower-merit designs that are uglier; then the descent from the seed; then
/// the multistart, whose seeds put the outer mirrors two layers weaker (a Chebyshev taper) and add
/// noise of up to three layers to each mirror and one order to each spacer. `on_progress` hears
/// the list and the restart reached after every record.
///
/// # Errors
/// A stack the kernel refuses, or an index of 0 at lambda0.
pub fn global_integer_search(
    r: &SearchRequest<'_>,
    stop: &AtomicBool,
    on_progress: &mut dyn FnMut(&[Candidate], usize),
) -> Result<Vec<Candidate>, FilterError> {
    let lambda0 = r.target.lambda0_nm;
    let (n_h, n_l) = (r.materials.h(lambda0).re, r.materials.l(lambda0).re);
    let ctx = Context {
        request: r,
        n_h,
        n_l,
        d_h: qw_thickness(n_h, lambda0),
        d_l: qw_thickness(n_l, lambda0),
        tilted: r.target.hold_aoi_deg > r.target.aoi_deg,
    };
    let seed = r
        .rng_seed
        .map(|s| if s == 0 { 1 } else { s })
        .unwrap_or_else(|| {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default();
            now.subsec_nanos() | 1
        });
    let mut rng = Rng::new(seed);
    let n = r.cavities;
    let mut recorder = Recorder {
        candidates: Vec::new(),
        iteration: 0,
    };

    let seed_mirrors: Vec<i64> = match &r.seed_mirrors {
        Some(v) if v.len() == n + 1 => v.iter().map(|&g| clamp_mirror(g)).collect(),
        _ => vec![clamp_mirror(js_round(r.seed_mirror) as i64); n + 1],
    };
    let seed_spacers = vec![clamp_order(js_round(r.seed_spacer) as i64); n];
    recorder.record(
        ctx.candidate(&seed_mirrors, &seed_spacers, None, true)?,
        false,
        on_progress,
    );
    recorder.record(
        descend(&seed_mirrors, &seed_spacers, &ctx, stop)?,
        false,
        on_progress,
    );

    for _ in 0..r.restarts {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let mirrors: Vec<i64> = seed_mirrors
            .iter()
            .enumerate()
            .map(|(i, &g)| {
                let taper = if i == 0 || i == n { -2 } else { 0 };
                let noise = js_round((rng.uniform() - 0.5) * 6.0) as i64;
                clamp_mirror(g + taper + noise)
            })
            .collect();
        let spacers: Vec<i64> = seed_spacers
            .iter()
            .map(|&s| clamp_order(s + js_round((rng.uniform() - 0.5) * 2.0) as i64))
            .collect();
        recorder.record(descend(&mirrors, &spacers, &ctx, stop)?, true, on_progress);
    }
    Ok(recorder.candidates)
}
