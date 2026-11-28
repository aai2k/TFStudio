//! The search's moves: a destroy operator changes the incumbent in a window of layers, the destroyed
//! design is refined, and a repair rebuilds the window.
//!
//! Destroys: melt (the window becomes one layer of the same optical thickness), drop (one layer
//! loses a half wave at a pass point), floor (layers held at the floor deleted), half (one layer
//! gains a half wave at a pass point) and copy (the window copied after itself). Repairs: carve
//! (probe needles inside the window), pair (floor-thick layers around a spacer at the best needle
//! minimum) and refine (the destroyed design refined, nothing more).
//!
//! Moves are drawn on the calling thread ([`draw_move`], the only function here that reads the
//! random stream); a child runs on a job ([`run_child`]) and draws nothing, so its result is a pure
//! function of its item.

use super::evaluator::{Evaluator, Spec};
use super::film::{Film, Held, Stack, insert_layer, merged_count, normalize, optical_thickness};
use super::needle::{SPACERS, Window, apply_pair, probe_step, scan_window};
use super::points::{Point, half_wave};
use tf_design::Side;
use tf_refine::Rng;

pub const DESTROYS: [&str; 5] = ["melt", "drop", "floor", "half", "copy"];
pub const REPAIRS: [&str; 3] = ["carve", "pair", "refine"];
/// A window of up to ceil(0.3 N) layers.
pub const FRAC: f64 = 0.3;
/// Carve's candidates per scan.
pub const TRIES: usize = 3;
/// Floor deletes 1 to 3 held layers.
pub const MAX_FLOOR_DELETIONS: usize = 3;

pub const D_DROP: usize = 1;
pub const D_COPY: usize = 4;
pub const R_CARVE: usize = 0;
pub const R_PAIR: usize = 1;
pub const R_REFINE: usize = 2;

/// One drawn move.
#[derive(Clone, Debug, PartialEq)]
pub struct Move {
    pub destroy: usize,
    pub repair: usize,
    /// The window's width.
    pub w: usize,
    pub k0: usize,
    /// The pool index of the melted layer's material.
    pub mat: usize,
    /// The layers held at the floor that floor deletes.
    pub count: usize,
    /// The layer drop and half act on.
    pub layer: usize,
    /// The pass point drop and half act at.
    pub point: Option<usize>,
    /// The pair's spacer, in floors.
    pub spacer: f64,
}

/// What a move is drawn from.
pub struct DrawContext<'a> {
    pub spec: &'a Spec,
    pub layers: &'a [Film],
    /// The layers held at the floor.
    pub bound: &'a [usize],
    /// The layers that can drop a half wave.
    pub thick: &'a [usize],
    pub points: &'a [Point],
    pub pass: &'a [usize],
    pub destroy_weights: &'a [f64],
    pub repair_weights: &'a [f64],
    pub ok_repair: [bool; 3],
}

/// An operator drawn with probability in proportion to its weight among those allowed; None when
/// none is. Always one draw.
pub fn roulette(rng: &mut Rng, weights: &[f64], ok: &[bool]) -> Option<usize> {
    let s: f64 = weights
        .iter()
        .zip(ok)
        .filter(|(_, o)| **o)
        .map(|(w, _)| w)
        .sum();
    let mut u = rng.uniform() * s;
    let mut last = None;
    for (i, w) in weights.iter().enumerate() {
        if !ok[i] {
            continue;
        }
        last = Some(i);
        if u < *w {
            return Some(i);
        }
        u -= w;
    }
    last
}

fn draw_index(rng: &mut Rng, n: usize) -> usize {
    (rng.uniform() * n as f64).floor() as usize
}

struct Bounds {
    wmax: usize,
    wcopy: isize,
    ok_destroy: [bool; 5],
}

/// The widest window, the widest copy that fits under the cap, and the destroys the incumbent
/// allows.
fn move_bounds(c: &DrawContext<'_>) -> Bounds {
    let n = c.layers.len();
    let wmax = (((FRAC * n as f64).ceil() as usize).max(1)).min(n);
    let wcopy = (wmax as isize).min(c.spec.max_layers as isize - n as isize);
    Bounds {
        wmax,
        wcopy,
        ok_destroy: [
            n > 0,
            !c.thick.is_empty(),
            !c.bound.is_empty(),
            n > 0 && !c.pass.is_empty(),
            wcopy >= 2,
        ],
    }
}

/// A pool index; a one-layer melt does not keep the layer's own material.
fn draw_material(rng: &mut Rng, c: &DrawContext<'_>, w: usize, k0: usize) -> usize {
    let pool = &c.spec.pool;
    let mat = draw_index(rng, pool.len());
    let same =
        w == 1 && !c.layers.is_empty() && pool.get(mat) == c.layers.get(k0).map(|l| &l.material);
    if same { (mat + 1) % pool.len() } else { mat }
}

/// Every field drawn, in the order the lab draws them, whatever the destroy; the pass point only
/// when there are pass points. None when no destroy is allowed.
fn draw_fields(rng: &mut Rng, c: &DrawContext<'_>, b: &Bounds) -> Option<Move> {
    let n = c.layers.len();
    let destroy = roulette(rng, c.destroy_weights, &b.ok_destroy);
    let repair = roulette(rng, c.repair_weights, &c.ok_repair).unwrap_or(R_REFINE);
    let w = 1 + draw_index(rng, b.wmax);
    let k0 = draw_index(rng, (n + 1).saturating_sub(w));
    let mat = draw_material(rng, c, w, k0);
    let count = 1 + draw_index(rng, c.bound.len().min(MAX_FLOOR_DELETIONS));
    let layer = k0 + draw_index(rng, w);
    let point = if c.pass.is_empty() {
        None
    } else {
        Some(c.pass[draw_index(rng, c.pass.len())])
    };
    let spacer = SPACERS[draw_index(rng, SPACERS.len())];
    Some(Move {
        destroy: destroy?,
        repair,
        w,
        k0,
        mat,
        count,
        layer,
        point,
        spacer,
    })
}

/// A layer that can drop a half wave, a pass point where it can, and the window placed around the
/// layer.
fn place_drop(rng: &mut Rng, c: &DrawContext<'_>, m: &mut Move) {
    m.layer = c.thick[draw_index(rng, c.thick.len())];
    let can: Vec<usize> = c
        .pass
        .iter()
        .copied()
        .filter(|&i| can_drop(c.spec, c.layers, m.layer, &c.points[i]))
        .collect();
    m.point = can.get(draw_index(rng, can.len())).copied();
    let back = draw_index(rng, m.w);
    m.k0 = m.layer.saturating_sub(back).min(c.layers.len() - m.w);
}

/// A window of 2 to wcopy layers, one shorter when its ends are of one material, so the copy does
/// not merge with the window.
fn place_copy(rng: &mut Rng, c: &DrawContext<'_>, m: &mut Move, wcopy: isize) {
    m.w = 2 + draw_index(rng, (wcopy - 1).max(0) as usize);
    m.k0 = draw_index(rng, (c.layers.len() + 1).saturating_sub(m.w));
    if c.layers[m.k0].material == c.layers[m.k0 + m.w - 1].material {
        m.w -= 1;
    }
}

/// One child's move from the incumbent, or None when no destroy is allowed.
pub fn draw_move(rng: &mut Rng, c: &DrawContext<'_>) -> Option<Move> {
    let b = move_bounds(c);
    let mut m = draw_fields(rng, c, &b)?;
    if m.destroy == D_DROP {
        place_drop(rng, c, &mut m);
    }
    if m.destroy == D_COPY {
        place_copy(rng, c, &mut m, b.wcopy);
    }
    Some(m)
}

/// Layer `k` can lose a half wave at the point and keep at least the floor, with some thickness
/// left.
pub fn can_drop(spec: &Spec, layers: &[Film], k: usize, point: &Point) -> bool {
    let d = layers[k].thickness - half_wave(spec, &layers[k].material, point);
    d >= spec.floor && d > 0.0
}

/// The layers that can drop a half wave at one of the pass points, in order.
pub fn drop_layers(spec: &Spec, layers: &[Film], points: &[Point], pass: &[usize]) -> Vec<usize> {
    (0..layers.len())
        .filter(|&k| pass.iter().any(|&i| can_drop(spec, layers, k, &points[i])))
        .collect()
}

// ── Destroys ────────────────────────────────────────────────────────────────

/// The destroyed design and the window [k0, k1) the repair works in.
#[derive(Clone, Debug)]
pub struct Destroyed {
    pub layers: Stack,
    pub k0: usize,
    pub k1: usize,
}

fn shift_layer(layers: &[Film], k: usize, dt: f64) -> Stack {
    let mut out = layers.to_vec();
    out[k].thickness += dt;
    out
}

/// The window becomes one layer of pool material `m.mat` with the window's optical thickness at the
/// reference wavelength, at least the floor; the repair works on that layer, merged with a
/// neighbour of its material.
fn melt(spec: &Spec, layers: &[Film], m: &Move) -> Destroyed {
    let material = &spec.pool[m.mat];
    let n_ref = |id: &str| spec.n_ref(id);
    let opt = optical_thickness(&n_ref, &layers[m.k0..m.k0 + m.w]);
    let rest: Stack = layers
        .iter()
        .enumerate()
        .filter(|(k, _)| *k < m.k0 || *k >= m.k0 + m.w)
        .map(|(_, l)| l.clone())
        .collect();
    let t = insert_layer(
        &rest,
        m.k0,
        material,
        (opt / spec.n_ref(material)).max(spec.floor),
    );
    let at = if m.k0 > 0 && t[m.k0 - 1].material == *material {
        m.k0 - 1
    } else {
        m.k0
    };
    Destroyed {
        layers: normalize(&t),
        k0: at,
        k1: at + 1,
    }
}

/// The drawn layer loses a half wave at the pass point, which keeps T and R there; the repair works
/// in the drawn window.
fn drop_half(spec: &Spec, layers: &[Film], m: &Move, points: &[Point], sign: f64) -> Destroyed {
    let point = &points[m.point.expect("a drop or a half has a pass point")];
    let hw = half_wave(spec, &layers[m.layer].material, point);
    Destroyed {
        layers: shift_layer(layers, m.layer, sign * hw),
        k0: m.k0,
        k1: m.k0 + m.w,
    }
}

/// The first `m.count` layers held at the floor deleted; the repair works on the whole design.
fn floor_delete(layers: &[Film], m: &Move, bound: &[usize]) -> Destroyed {
    let gone = &bound[..m.count.min(bound.len())];
    let cleared: Stack = layers
        .iter()
        .enumerate()
        .map(|(k, l)| {
            Film::new(
                &l.material,
                if gone.contains(&k) { 0.0 } else { l.thickness },
            )
        })
        .collect();
    let t = normalize(&cleared);
    let k1 = t.len();
    Destroyed {
        layers: t,
        k0: 0,
        k1,
    }
}

/// The window copied right after itself; the repair works in both.
fn copy_window(layers: &[Film], m: &Move) -> Destroyed {
    let end = m.k0 + m.w;
    let mut doubled: Stack = layers[..end].to_vec();
    doubled.extend_from_slice(&layers[m.k0..end]);
    doubled.extend_from_slice(&layers[end..]);
    Destroyed {
        layers: normalize(&doubled),
        k0: m.k0,
        k1: m.k0 + 2 * m.w,
    }
}

/// The destroyed design and the window the repair works in. `bound`: the layers held at the floor
/// of the incumbent.
pub fn destroy(
    spec: &Spec,
    layers: &[Film],
    m: &Move,
    bound: &[usize],
    points: &[Point],
) -> Destroyed {
    match m.destroy {
        0 => melt(spec, layers, m),
        1 => drop_half(spec, layers, m, points, -1.0),
        2 => floor_delete(layers, m, bound),
        3 => drop_half(spec, layers, m, points, 1.0),
        _ => copy_window(layers, m),
    }
}

// ── Repairs ─────────────────────────────────────────────────────────────────

/// Without a floor, refinement can delete layers and shorten the window.
fn clamp_window(n: usize, k0: usize, k1: usize) -> (usize, usize) {
    let hi = k1.min(n);
    (k0.min(hi), hi)
}

/// Probe needles in [k0, k1), the best [`TRIES`] of each scan tried in order, the first that lowers
/// the merit kept, until none does. With `fit` only insertions that fit under the layer cap are
/// scanned.
pub fn carve(ev: &Evaluator, layers: &[Film], mf: f64, k0: usize, k1: usize, fit: bool) -> Held {
    let spec = ev.spec();
    let mut cur = Held {
        layers: layers.to_vec(),
        mf,
    };
    let mut win = (k0, k1);
    loop {
        win = clamp_window(cur.layers.len(), win.0, win.1);
        let room = spec.max_layers as isize - cur.layers.len() as isize;
        let window = Window {
            k0: win.0,
            k1: win.1,
            fit,
            room,
            minima: false,
            max: TRIES,
        };
        let cands = scan_window(ev, &cur.layers, window);
        let Some((next, next_mf)) = probe_step(ev, &cur.layers, cur.mf, &cands, spec.max_layers)
        else {
            return cur;
        };
        let grown =
            (win.1 as isize + next.len() as isize - cur.layers.len() as isize).max(0) as usize;
        win = (win.0, grown);
        cur = Held {
            layers: next,
            mf: next_mf,
        };
    }
}

/// A floor-thick pair around a spacer of `spacer` floors at the lowest needle minimum in [k0, k1),
/// refined; with `fit` only where the pair (two layers more than the needle) fits under the cap. The
/// merit is infinite with the design unchanged when there is no minimum or no room.
pub fn pair(ev: &Evaluator, layers: &[Film], k0: usize, k1: usize, spacer: f64, fit: bool) -> Held {
    let spec = ev.spec();
    let n = layers.len();
    let room = spec.max_layers as isize - n as isize - 2;
    let (k0, k1) = clamp_window(n, k0, k1);
    let cands = scan_window(
        ev,
        layers,
        Window {
            k0,
            k1,
            fit,
            room,
            minima: true,
            max: 1,
        },
    );
    let paired = cands.first().and_then(|cand| {
        apply_pair(
            layers,
            cand,
            spacer * spec.floor,
            spec.floor,
            spec.side == Side::Back,
        )
    });
    match paired {
        Some(p) if p.len() <= spec.max_layers => {
            let r = ev.refine(&p);
            Held {
                layers: r.layers,
                mf: r.mf,
            }
        }
        _ => Held {
            layers: layers.to_vec(),
            mf: f64::INFINITY,
        },
    }
}

/// A child of a search round: the repair, the destroyed design, its window and spacer, the
/// destroyed design already refined (or none) and whether insertions must fit under the layer cap.
#[derive(Clone, Debug)]
pub struct ChildItem {
    pub repair: usize,
    pub dst: Stack,
    pub k0: usize,
    pub k1: usize,
    pub spacer: f64,
    pub pre: Option<Held>,
    pub fit: bool,
}

/// A child's design, its merit (infinite for no move or a design over the cap) and the refinement
/// of its destroyed design when this child made it.
#[derive(Clone, Debug)]
pub struct ChildResult {
    pub layers: Stack,
    pub mf: f64,
    pub refined: Option<Held>,
}

/// With `fit`, a pair child whose destroyed design has more than max_layers - 3 layers once merged
/// has no room for a pair after a refinement, which keeps the layer count under a floor.
fn pair_without_room(spec: &Spec, item: &ChildItem) -> bool {
    item.repair == R_PAIR && item.fit && merged_count(&item.dst) + 3 > spec.max_layers
}

/// The worker body of a search child: the destroyed design refined, or `pre`, then repaired.
pub fn run_child(ev: &Evaluator, item: ChildItem) -> ChildResult {
    let spec = ev.spec();
    if pair_without_room(spec, &item) {
        return ChildResult {
            layers: item.dst,
            mf: f64::INFINITY,
            refined: None,
        };
    }
    let refined = if item.pre.is_some() {
        None
    } else {
        let r = ev.refine(&item.dst);
        Some(Held {
            layers: r.layers,
            mf: r.mf,
        })
    };
    let start = item
        .pre
        .clone()
        .or_else(|| refined.clone())
        .expect("a refinement or a kept one");
    let out = match item.repair {
        R_CARVE => carve(ev, &start.layers, start.mf, item.k0, item.k1, item.fit),
        R_PAIR => pair(ev, &start.layers, item.k0, item.k1, item.spacer, item.fit),
        _ => start,
    };
    let mf = if out.layers.len() <= spec.max_layers {
        out.mf
    } else {
        f64::INFINITY
    };
    ChildResult {
        layers: out.layers,
        mf,
        refined,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_roulette_draws_in_proportion_among_the_allowed_and_always_draws_once() {
        let mut rng = Rng::new(7);
        let mut counts = [0usize; 3];
        for _ in 0..3000 {
            counts[roulette(&mut rng, &[1.0, 2.0, 1.0], &[true, true, false]).unwrap()] += 1;
        }
        assert_eq!(counts[2], 0);
        assert!(counts[1] > counts[0]);
        let mut a = Rng::new(7);
        let mut b = Rng::new(7);
        assert!(roulette(&mut a, &[1.0], &[false]).is_none());
        b.uniform();
        assert_eq!(a.uniform(), b.uniform());
    }

    #[test]
    fn a_window_is_clamped_to_the_design() {
        assert_eq!(clamp_window(5, 2, 9), (2, 5));
        assert_eq!(clamp_window(3, 4, 6), (3, 3));
    }
}
