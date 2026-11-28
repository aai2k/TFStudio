//! The linear algebra of the second-order steps: a Cholesky solve, the Steihaug conjugate
//! gradient, and the box-constrained quadratic program with its Cauchy point.
//!
//! The quadratic program is `min q(d) = 1/2 d^T H d + g^T d` over the box `lo <= d <= hi`, with
//! `lo <= 0 <= hi`. References: Nocedal and Wright, Numerical Optimization 2nd ed., Algorithm 7.2
//! (Steihaug), section 16.5 (the primal active set) and section 16.7 (the Cauchy point).

/// `a . b`, summed in order.
pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut sum = 0.0;
    for i in 0..a.len() {
        sum += a[i] * b[i];
    }
    sum
}

pub(crate) fn norm(a: &[f64]) -> f64 {
    dot(a, a).sqrt()
}

/// `A v` for a matrix given as rows.
pub(crate) fn mat_vec(a: &[Vec<f64>], v: &[f64]) -> Vec<f64> {
    a.iter().map(|row| dot(row, v)).collect()
}

/// The solution of `A x = b` for a symmetric `A` with its lower triangle filled, by `L L^T`; none
/// where `A` is not positive definite (a pivot that is not above zero).
pub(crate) fn cholesky_solve(a: &[Vec<f64>], b: &[f64]) -> Option<Vec<f64>> {
    let n = b.len();
    let mut l = vec![vec![0.0; n]; n];
    for i in 0..n {
        for j in 0..=i {
            let mut s = a[i][j];
            for k in 0..j {
                s -= l[i][k] * l[j][k];
            }
            if i == j {
                if s.is_nan() || s <= 0.0 {
                    return None;
                }
                l[i][i] = s.sqrt();
            } else {
                l[i][j] = s / l[j][j];
            }
        }
    }
    let mut y = vec![0.0; n];
    for i in 0..n {
        let mut s = b[i];
        for k in 0..i {
            s -= l[i][k] * y[k];
        }
        y[i] = s / l[i][i];
    }
    let mut x = vec![0.0; n];
    for i in (0..n).rev() {
        let mut s = y[i];
        for k in i + 1..n {
            s -= l[k][i] * x[k];
        }
        x[i] = s / l[i][i];
    }
    Some(x)
}

/// `z + tau d` with `tau >= 0` the root of `|z + tau d| = delta`.
fn to_boundary(z: &[f64], d: &[f64], delta: f64) -> Vec<f64> {
    let a = dot(d, d);
    let b = 2.0 * dot(z, d);
    let c = dot(z, z) - delta * delta;
    let discriminant = (b * b - 4.0 * a * c).max(0.0);
    let tau = if a > 1e-300 {
        (-b + discriminant.sqrt()) / (2.0 * a)
    } else {
        0.0
    };
    z.iter().zip(d).map(|(zi, di)| zi + tau * di).collect()
}

/// The Steihaug-Toint truncated conjugate gradient for `min 1/2 p^T H p + g^T p` over
/// `|p| <= delta`, from products `H v` alone: it stops on a direction of no curvature or at the
/// edge of the region, and on a residual under the Eisenstat-Walker forcing term.
pub(crate) fn steihaug_cg(
    hvp: &mut dyn FnMut(&[f64]) -> Vec<f64>,
    g: &[f64],
    delta: f64,
    max_iterations: usize,
) -> Vec<f64> {
    let n = g.len();
    let mut z = vec![0.0; n];
    let mut r = g.to_vec();
    let mut d: Vec<f64> = r.iter().map(|x| -x).collect();
    let gnorm = norm(g);
    let tolerance = 0.5_f64.min(gnorm.sqrt()) * gnorm;
    if gnorm < 1e-300 {
        return z;
    }
    let mut rr = dot(&r, &r);
    for _ in 0..max_iterations.min(n + 5) {
        let hd = hvp(&d);
        let dhd = dot(&d, &hd);
        if dhd <= 1e-16 * dot(&d, &d) {
            return to_boundary(&z, &d, delta);
        }
        let alpha = rr / dhd;
        let z_new: Vec<f64> = z.iter().zip(&d).map(|(zi, di)| zi + alpha * di).collect();
        if norm(&z_new) >= delta {
            return to_boundary(&z, &d, delta);
        }
        let r_new: Vec<f64> = r.iter().zip(&hd).map(|(ri, hi)| ri + alpha * hi).collect();
        z = z_new;
        r = r_new;
        if norm(&r) < tolerance {
            return z;
        }
        let rr_new = dot(&r, &r);
        let beta = rr_new / rr;
        for i in 0..n {
            d[i] = -r[i] + beta * d[i];
        }
        rr = rr_new;
    }
    z
}

/// `1/2 d^T H d + g^T d`.
pub(crate) fn box_qp_value(h: &[Vec<f64>], g: &[f64], delta: &[f64]) -> f64 {
    let mut q = 0.0;
    for i in 0..g.len() {
        let mut hd = 0.0;
        for j in 0..g.len() {
            hd += h[i][j] * delta[j];
        }
        q += delta[i] * (g[i] + 0.5 * hd);
    }
    q
}

/// The minimizer found by [`solve_box_qp`] and whether the conditions of optimality hold at it;
/// where the pass cap stopped the solver it is the last feasible iterate.
pub(crate) struct BoxQp {
    pub delta: Vec<f64>,
    pub converged: bool,
}

/// The step the free set took: how far, the variable that blocked it and whether it was pinned.
struct FreeSetStep {
    t: f64,
    block: Option<usize>,
    pinned: bool,
}

/// The primal active-set solver for a strictly convex `H` (the caller damps it until it is, and
/// raises the damping where this returns none). Each pass solves the equality-constrained
/// problem on the free set, takes the largest feasible step toward it and pins the variable that
/// blocks, or, at the minimizer of the free set, releases the pinned variable whose multiplier
/// points furthest back into the feasible region.
pub(crate) fn solve_box_qp(h: &[Vec<f64>], g: &[f64], lo: &[f64], hi: &[f64]) -> Option<BoxQp> {
    let n = g.len();
    let mut fixed = vec![0_i8; n];
    let mut delta = vec![0.0; n];
    let mut released: Option<usize> = None;
    for _ in 0..4 * n + 20 {
        let step = free_set_step(h, g, lo, hi, &mut delta, &mut fixed)?;
        if step.pinned {
            // Released with a multiplier of the wrong sign, a variable moves off its bound.
            // Pinned straight back with no move, its multiplier was rounding noise: the point is
            // already the minimizer.
            if step.t == 0.0 && step.block == released {
                return Some(BoxQp {
                    delta,
                    converged: true,
                });
            }
            if step.t > 0.0 {
                released = None;
            }
            continue;
        }
        released = kkt_release(h, g, &delta, &mut fixed);
        if released.is_none() {
            return Some(BoxQp {
                delta,
                converged: true,
            });
        }
    }
    Some(BoxQp {
        delta,
        converged: false,
    })
}

/// One pass on the free set: its sub-problem, the feasible step toward it, the blocking variable
/// pinned. None where the sub-problem is not positive definite.
fn free_set_step(
    h: &[Vec<f64>],
    g: &[f64],
    lo: &[f64],
    hi: &[f64],
    delta: &mut [f64],
    fixed: &mut [i8],
) -> Option<FreeSetStep> {
    let n = g.len();
    let free: Vec<usize> = (0..n).filter(|&i| fixed[i] == 0).collect();
    if free.is_empty() {
        return Some(FreeSetStep {
            t: 0.0,
            block: None,
            pinned: false,
        });
    }
    // H_FF d = -(g_F + H_FW d_W)
    let nf = free.len();
    let mut sub = vec![vec![0.0; nf]; nf];
    let mut rhs = vec![0.0; nf];
    for a in 0..nf {
        let mut right = -g[free[a]];
        for i in 0..n {
            if fixed[i] != 0 {
                right -= h[free[a]][i] * delta[i];
            }
        }
        rhs[a] = right;
        for b in 0..nf {
            sub[a][b] = h[free[a]][free[b]];
        }
    }
    let target = cholesky_solve(&sub, &rhs)?;

    // The largest feasible step t in [0, 1] toward the solution, and the first variable to hit
    // a bound.
    let (mut t, mut block, mut side) = (1.0, None, 0_i8);
    for a in 0..nf {
        let i = free[a];
        let (from, to) = (delta[i], target[a]);
        if to < lo[i] - 1e-15 {
            let tt = (lo[i] - from) / (to - from);
            if tt < t {
                (t, block, side) = (tt, Some(i), -1);
            }
        } else if to > hi[i] + 1e-15 {
            let tt = (hi[i] - from) / (to - from);
            if tt < t {
                (t, block, side) = (tt, Some(i), 1);
            }
        }
    }
    for a in 0..nf {
        let i = free[a];
        delta[i] += t * (target[a] - delta[i]);
    }
    if let Some(i) = block {
        delta[i] = if side < 0 { lo[i] } else { hi[i] };
        fixed[i] = side;
    }
    Some(FreeSetStep {
        t,
        block,
        pinned: block.is_some(),
    })
}

/// Releases the pinned variable whose multiplier `(H d + g)_i` points furthest back into the
/// feasible region (negative at the lower bound, positive at the upper), one at a time, which is
/// what the method's finite termination rests on. A multiplier within the rounding error of its
/// own sum, `n eps (|g_i| + sum_j |H_ij d_j|)` (Higham, Accuracy and Stability of Numerical
/// Algorithms 2nd ed., section 3.1), and never below 1e-12, counts as zero. Returns the released
/// variable, none where every multiplier has the sign optimality asks for.
fn kkt_release(h: &[Vec<f64>], g: &[f64], delta: &[f64], fixed: &mut [i8]) -> Option<usize> {
    let n = g.len();
    let roundoff = n as f64 * f64::EPSILON;
    let (mut release, mut most) = (None, 0.0);
    for i in 0..n {
        if fixed[i] == 0 {
            continue;
        }
        let (mut s, mut size) = (0.0, g[i].abs());
        for j in 0..n {
            let t = h[i][j] * delta[j];
            s += t;
            size += t.abs();
        }
        let multiplier = s + g[i];
        let inward = if fixed[i] < 0 {
            multiplier
        } else {
            -multiplier
        };
        if inward < -(1e-12_f64).max(roundoff * size) && inward < most {
            most = inward;
            release = Some(i);
        }
    }
    if let Some(i) = release {
        fixed[i] = 0;
    }
    release
}

/// The breakpoints along `-g`: the step at which each variable reaches its bound.
fn breakpoints(g: &[f64], lo: &[f64], hi: &[f64]) -> Vec<f64> {
    (0..g.len())
        .map(|i| {
            if g[i] > 0.0 {
                -lo[i] / g[i]
            } else if g[i] < 0.0 {
                -hi[i] / g[i]
            } else {
                f64::INFINITY
            }
        })
        .collect()
}

/// `dq/ds` and `d^2 q/ds^2` at `s = 0` along `D + s p`.
fn slope_and_curvature(h: &[Vec<f64>], g: &[f64], d: &[f64], p: &[f64]) -> (f64, f64) {
    let (mut slope, mut curve) = (0.0, 0.0);
    for i in 0..g.len() {
        if p[i] == 0.0 {
            continue;
        }
        let (mut hp, mut hd) = (0.0, 0.0);
        for j in 0..g.len() {
            hp += h[i][j] * p[j];
            hd += h[i][j] * d[j];
        }
        slope += p[i] * (g[i] + hd);
        curve += p[i] * hp;
    }
    (slope, curve)
}

/// The distinct breakpoints above zero in ascending order, then infinity.
fn stops_of(breaks: &[f64]) -> Vec<f64> {
    let mut stops: Vec<f64> = breaks.iter().copied().filter(|&t| t > 0.0).collect();
    stops.push(f64::INFINITY);
    stops.sort_by(|a, b| a.total_cmp(b));
    stops.dedup();
    stops
}

/// The Cauchy point of the box QP from `d = 0` for a positive definite `H`: the first local
/// minimizer of `q` along the projected steepest-descent path `P[-t g]`.
pub(crate) fn box_cauchy_point(h: &[Vec<f64>], g: &[f64], lo: &[f64], hi: &[f64]) -> Vec<f64> {
    let along = |t: f64| -> Vec<f64> {
        (0..g.len())
            .map(|i| (-t * g[i]).max(lo[i]).min(hi[i]))
            .collect()
    };
    let breaks = breakpoints(g, lo, hi);
    let mut previous = 0.0;
    for next in stops_of(&breaks) {
        let p: Vec<f64> = (0..g.len())
            .map(|i| if breaks[i] > previous { -g[i] } else { 0.0 })
            .collect();
        let (slope, curve) = slope_and_curvature(h, g, &along(previous), &p);
        if slope >= 0.0 {
            break;
        }
        let s_min = -slope / curve;
        if s_min < next - previous {
            return along(previous + s_min);
        }
        previous = next;
    }
    along(previous)
}

/// The Cauchy point where `H` may be indefinite, as the trust-region step needs it: on a
/// stretch of the path with no positive curvature `q` falls to the next breakpoint (Nocedal and
/// Wright, p. 555), so every variable with `g_i != 0` needs a finite bound on its side, which the
/// trust region gives it. A variable whose breakpoint the path has passed sits exactly on its
/// bound, since `-t g_i` at the breakpoint can round to within one ulp of it and the subspace
/// minimization would then take the variable as free.
pub(crate) fn indefinite_cauchy_point(
    h: &[Vec<f64>],
    g: &[f64],
    lo: &[f64],
    hi: &[f64],
) -> Vec<f64> {
    let breaks = breakpoints(g, lo, hi);
    let along = |t: f64| -> Vec<f64> {
        (0..g.len())
            .map(|i| {
                if breaks[i] <= t {
                    if g[i] > 0.0 { lo[i] } else { hi[i] }
                } else {
                    (-t * g[i]).max(lo[i]).min(hi[i])
                }
            })
            .collect()
    };
    let mut previous = 0.0;
    for next in stops_of(&breaks) {
        let p: Vec<f64> = (0..g.len())
            .map(|i| if breaks[i] > previous { -g[i] } else { 0.0 })
            .collect();
        let (slope, curve) = slope_and_curvature(h, g, &along(previous), &p);
        if slope >= 0.0 {
            break;
        }
        let s_min = if curve > 0.0 {
            -slope / curve
        } else {
            f64::INFINITY
        };
        if s_min < next - previous {
            return along(previous + s_min);
        }
        if next == f64::INFINITY {
            break;
        }
        previous = next;
    }
    along(previous)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cholesky_solves_a_positive_definite_system_and_refuses_an_indefinite_one() {
        let a = vec![vec![4.0, 2.0], vec![2.0, 3.0]];
        let x = cholesky_solve(&a, &[2.0, 1.0]).unwrap();
        assert!((x[0] - 0.5).abs() < 1e-15 && x[1].abs() < 1e-15);
        assert!(cholesky_solve(&[vec![1.0, 2.0], vec![2.0, 1.0]], &[1.0, 1.0]).is_none());
    }

    #[test]
    fn steihaug_lowers_the_model_inside_the_region_and_ends_on_its_edge_outside() {
        let h = vec![vec![2.0, 0.0], vec![0.0, 4.0]];
        let g = [-2.0, -4.0];
        let mut hvp = |v: &[f64]| mat_vec(&h, v);
        // The Newton step is (1, 1), of length 1.41; the forcing term stops the iteration short
        // of it, with the model lowered.
        let inside = steihaug_cg(&mut hvp, &g, 10.0, 10);
        assert!(norm(&inside) < 10.0 && box_qp_value(&h, &g, &inside) < -2.0);
        let edge = steihaug_cg(&mut hvp, &g, 0.5, 10);
        assert!((norm(&edge) - 0.5).abs() < 1e-12);
        // A direction of negative curvature runs to the edge.
        let negative = vec![vec![-1.0]];
        let mut hvp_negative = |v: &[f64]| mat_vec(&negative, v);
        let along = steihaug_cg(&mut hvp_negative, &[-1.0], 3.0, 10);
        assert!((along[0] - 3.0).abs() < 1e-12);
    }

    #[test]
    fn the_box_qp_pins_what_the_box_blocks() {
        // The minimizer of q is (1, 1); the box stops the second variable at 0.5.
        let h = vec![vec![2.0, 0.0], vec![0.0, 2.0]];
        let g = [-2.0, -2.0];
        let qp = solve_box_qp(&h, &g, &[-5.0, -5.0], &[5.0, 0.5]).unwrap();
        assert!(qp.converged);
        assert!((qp.delta[0] - 1.0).abs() < 1e-12 && (qp.delta[1] - 0.5).abs() < 1e-12);
        let cauchy = box_cauchy_point(&h, &g, &[-5.0, -5.0], &[5.0, 0.5]);
        assert!(box_qp_value(&h, &g, &cauchy) <= 0.0);
    }
}
