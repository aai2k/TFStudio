//! The step of one trust-region iteration: an approximate minimizer of the model
//! `q(s) = g^T s + 1/2 s^T B s` over the box `lo <= s <= hi`, where `lo <= 0 <= hi` and every
//! bound is within the trust radius `delta`. The method follows `refine.c` from the synthesis lab.
//!
//! First the Cauchy point, the first minimizer of `q` along the projected steepest-descent path
//! (Nocedal and Wright, Numerical Optimization 2nd ed., eqs. 16.70-16.73), then the subspace
//! minimization of Lin and More (SIAM J. Optim. 9, 1100 (1999), sections 4 and 6): minor
//! iterates, each conjugate gradients on the variables free at `s` and a projected search along
//! their direction. The minor iterates go on in the face the search leaves until a search meets
//! no bound, or takes the whole conjugate-gradient step to the edge of the trust region; at most
//! `2 n + 5` of them. Every variable a search carries across a bound goes onto it, so several
//! layers can reach the floor in one iteration. `B` need not be positive definite.

use crate::linalg::{box_qp_value, dot, indefinite_cauchy_point, mat_vec};

/// Lin and More's sufficient decrease constant (p. 1120).
const MU0: f64 = 0.01;
/// The residual of the conjugate gradients may fall to this much of its start.
const CG_SHRINK: f64 = 1e-24;

/// The model and its box: `B`, `g`, the bounds and the trust radius.
struct Model<'a> {
    b: &'a [Vec<f64>],
    g: &'a [f64],
    lo: &'a [f64],
    hi: &'a [f64],
    delta: f64,
}

/// What a step came to: the step and the model `q(s)` there, which is at most its value at the
/// Cauchy point.
pub(crate) struct TrustStep {
    pub s: Vec<f64>,
    pub q: f64,
}

/// The step for the model `{ b, g }` over `lo <= s <= hi`, `|s_i| <= delta`.
pub(crate) fn box_trust_step(
    b: &[Vec<f64>],
    g: &[f64],
    lo: &[f64],
    hi: &[f64],
    delta: f64,
) -> TrustStep {
    let model = Model {
        b,
        g,
        lo,
        hi,
        delta,
    };
    let mut s = indefinite_cauchy_point(b, g, lo, hi);
    for _ in 0..2 * s.len() + 5 {
        if !minor_iterate(&model, &mut s) {
            break;
        }
    }
    let q = box_qp_value(b, g, &s);
    TrustStep { s, q }
}

/// One minor iterate from `s`, moving `s` in place. Whether another follows: the search met a
/// bound and did not take the whole conjugate-gradient step to the trust-region edge.
fn minor_iterate(model: &Model, s: &mut [f64]) -> bool {
    let free: Vec<bool> = (0..s.len())
        .map(|i| s[i] > model.lo[i] && s[i] < model.hi[i])
        .collect();
    if !free.contains(&true) {
        return false;
    }
    let bs = mat_vec(model.b, s);
    let r: Vec<f64> = model.g.iter().zip(&bs).map(|(g, b)| g + b).collect();
    let Some(cg) = face_cg(model, s, &r, &free) else {
        return false;
    };
    let Some(moved) = projected_search(model, s, &cg.p, &r) else {
        return false;
    };
    moved.met && !(cg.edge && moved.whole)
}

struct FaceStep {
    p: Vec<f64>,
    edge: bool,
}

/// The largest `t >= 0` at which `s + p + t dir` first puts a variable on a face of the trust
/// region `|x_i| = delta`. Held variables have `dir_i = 0`.
fn to_edge(s: &[f64], p: &[f64], dir: &[f64], delta: f64) -> f64 {
    let mut t = f64::INFINITY;
    for i in 0..dir.len() {
        if dir[i] == 0.0 {
            continue;
        }
        let face = if dir[i] > 0.0 { delta } else { -delta };
        t = t.min((face - (s[i] + p[i])) / dir[i]);
    }
    t.max(0.0)
}

/// Conjugate gradients on one face of the box: from the step `s`, on the variables free at `s`
/// with the others held, they minimize `q(s + p) = q(s) + r^T p + 1/2 p^T B p`, `r = g + B s`,
/// blind to the bounds. They stop where `s + p` reaches the edge of the trust region, and along a
/// direction of non-positive curvature they go on to that edge (Steihaug). At most `2 nf + 5`
/// iterations for `nf` free variables, ending early when `|residual|^2` falls to a trillionth of
/// a trillionth of its start. None where `r` is zero on the free variables.
fn face_cg(model: &Model, s: &[f64], r: &[f64], free: &[bool]) -> Option<FaceStep> {
    let n = s.len();
    let mut res: Vec<f64> = (0..n).map(|i| if free[i] { -r[i] } else { 0.0 }).collect();
    let mut rr = dot(&res, &res);
    if rr.is_nan() || rr <= 0.0 {
        return None;
    }
    let rr0 = rr;
    let cap = 2 * free.iter().filter(|&&f| f).count() + 5;
    let mut p = vec![0.0; n];
    let mut dir = res.clone();
    for _ in 0..cap {
        let bd: Vec<f64> = (0..n)
            .map(|i| if free[i] { dot(&model.b[i], &dir) } else { 0.0 })
            .collect();
        let dbd = dot(&dir, &bd);
        let alpha = if dbd > 0.0 { rr / dbd } else { f64::INFINITY };
        let t = to_edge(s, &p, &dir, model.delta);
        if alpha >= t {
            add_scaled(&mut p, t, &dir);
            return Some(FaceStep { p, edge: true });
        }
        add_scaled(&mut p, alpha, &dir);
        add_scaled(&mut res, -alpha, &bd);
        let rn = dot(&res, &res);
        if rn <= CG_SHRINK * rr0 {
            break;
        }
        let beta = rn / rr;
        rr = rn;
        for i in 0..n {
            dir[i] = res[i] + beta * dir[i];
        }
    }
    Some(FaceStep { p, edge: false })
}

fn add_scaled(x: &mut [f64], a: f64, v: &[f64]) {
    for i in 0..x.len() {
        x[i] += a * v[i];
    }
}

struct Moved {
    /// The step reached the first breakpoint.
    met: bool,
    /// The step took all of `p`.
    whole: bool,
}

/// The bound variable `i` moves toward along `p`.
fn bound_ahead(model: &Model, p: &[f64], i: usize) -> f64 {
    if p[i] > 0.0 { model.hi[i] } else { model.lo[i] }
}

/// The first breakpoint along `p` from `s`: the step at which a variable first reaches a bound,
/// and which one; infinity and none when none does.
fn first_break(model: &Model, s: &[f64], p: &[f64]) -> (f64, Option<usize>) {
    let (mut t, mut at) = (f64::INFINITY, None);
    for i in 0..p.len() {
        if p[i] == 0.0 {
            continue;
        }
        let ti = (bound_ahead(model, p, i) - s[i]) / p[i];
        if ti < t {
            t = ti;
            at = Some(i);
        }
    }
    (t, at)
}

/// The move `u = P(s + a p) - s`, with every variable the step carries to or across a bound
/// exactly on it.
fn projected_move(model: &Model, s: &[f64], p: &[f64], a: f64) -> Vec<f64> {
    (0..p.len())
        .map(|i| {
            if p[i] == 0.0 {
                return 0.0;
            }
            let x = s[i] + a * p[i];
            if x <= model.lo[i] {
                model.lo[i] - s[i]
            } else if x >= model.hi[i] {
                model.hi[i] - s[i]
            } else {
                a * p[i]
            }
        })
        .collect()
}

/// The model's change `q(s + u) - q(s) = r^T u + 1/2 u^T B u` for the move at `a`, and `r^T u`.
fn trial_change(model: &Model, s: &[f64], p: &[f64], r: &[f64], a: f64) -> (f64, f64) {
    let u = projected_move(model, s, p, a);
    let ru = dot(r, &u);
    (ru + 0.5 * dot(&u, &mat_vec(model.b, &u)), ru)
}

/// The projected search of Lin and More: along the direction `p` from `s` the trial is
/// `s + a p` projected onto the box, `a = 1` halved until the model falls by `MU0` of its linear
/// change, or the first breakpoint when no `a` past it does. Moves `s`; none, with `s` unchanged,
/// when the model does not fall.
fn projected_search(model: &Model, s: &mut [f64], p: &[f64], r: &[f64]) -> Option<Moved> {
    let (brk, at) = first_break(model, s, p);
    let mut a = 1.0;
    while a > brk {
        let (dq, ru) = trial_change(model, s, p, r, a);
        if dq <= MU0 * ru.min(0.0) {
            break;
        }
        a *= 0.5;
    }
    if a < 1.0 && a < brk {
        a = brk;
    }
    let (dq, _) = trial_change(model, s, p, r, a);
    if dq.is_nan() || dq >= 0.0 {
        return None;
    }
    // A step that reaches the first breakpoint puts its variable exactly on the bound, so that
    // variable is held from the next minor iterate.
    for i in 0..p.len() {
        if p[i] == 0.0 {
            continue;
        }
        let x = if a >= brk && Some(i) == at {
            bound_ahead(model, p, i)
        } else {
            s[i] + a * p[i]
        };
        s[i] = x.max(model.lo[i]).min(model.hi[i]);
    }
    Some(Moved {
        met: a >= brk,
        whole: a >= 1.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_step_stays_in_the_box_and_is_no_worse_than_the_cauchy_point() {
        // An indefinite model: the second direction has negative curvature, so the step runs
        // to the edge of the box there.
        let b = vec![vec![2.0, 0.0], vec![0.0, -1.0]];
        let g = [-1.0, -0.5];
        let (lo, hi) = ([-2.0, -2.0], [2.0, 2.0]);
        let step = box_trust_step(&b, &g, &lo, &hi, 2.0);
        let cauchy = indefinite_cauchy_point(&b, &g, &lo, &hi);
        assert!(step.q <= box_qp_value(&b, &g, &cauchy) && step.q < 0.0);
        assert!(step.s.iter().all(|x| x.abs() <= 2.0));
        assert_eq!(step.s[1], 2.0);
    }
}
