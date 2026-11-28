//! Minima of a function of one variable: the local minima of a sampled curve, the parabola
//! through three of its samples, and Brent's minimisation on a bracket (Brent, Algorithms
//! for Minimization without Derivatives, 1973, ch. 5): parabolic steps through the three
//! best points, golden-section steps where a parabola would leave the bracket or shrink it
//! too slowly.

const GOLDEN: f64 = 0.381_966_011_250_105_1;

/// Indices of the samples no higher than their neighbours, ends included.
pub fn local_minima(values: &[f64]) -> Vec<usize> {
    let n = values.len();
    (0..n)
        .filter(|&i| {
            let left = if i > 0 { values[i - 1] } else { f64::INFINITY };
            let right = if i + 1 < n {
                values[i + 1]
            } else {
                f64::INFINITY
            };
            values[i] <= left && values[i] <= right
        })
        .collect()
}

/// The parabola through the samples `i - 1`, `i` and `i + 1` of a curve.
pub struct Parabola {
    x: [f64; 3],
    y: [f64; 3],
}

impl Parabola {
    pub fn through(xs: &[f64], ys: &[f64], i: usize) -> Parabola {
        Parabola {
            x: [xs[i - 1], xs[i], xs[i + 1]],
            y: [ys[i - 1], ys[i], ys[i + 1]],
        }
    }

    /// Its value at `x`.
    pub fn at(&self, x: f64) -> f64 {
        let ([x0, x1, x2], [y0, y1, y2]) = (self.x, self.y);
        y0 * (x - x1) * (x - x2) / ((x0 - x1) * (x0 - x2))
            + y1 * (x - x0) * (x - x2) / ((x1 - x0) * (x1 - x2))
            + y2 * (x - x0) * (x - x1) / ((x2 - x0) * (x2 - x1))
    }

    /// The wavelength of its vertex; the middle sample where it has none.
    pub fn vertex(&self) -> f64 {
        let ([x0, x1, x2], [y0, y1, y2]) = (self.x, self.y);
        let p = (x1 - x0) * (y1 - y2);
        let q = (x1 - x2) * (y1 - y0);
        let denominator = 2.0 * (p - q);
        if denominator != 0.0 {
            x1 - ((x1 - x0) * p - (x1 - x2) * q) / denominator
        } else {
            x1
        }
    }

    /// Whether it opens upward.
    pub fn convex(&self) -> bool {
        let ([x0, x1, x2], [y0, y1, y2]) = (self.x, self.y);
        (y0 - y1) / (x0 - x1) < (y2 - y1) / (x2 - x1)
    }
}

/// The best three points a bracket holds, `x` the best, and the bracket `[a, b]`.
struct State {
    a: f64,
    b: f64,
    x: f64,
    fx: f64,
    w: f64,
    fw: f64,
    v: f64,
    fv: f64,
}

/// The sign of `x`, taking 1 for 0 and for NaN, as `Math.sign(x || 1)` does.
fn sign_or_one(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x.signum()
    }
}

/// The parabolic step from `x` through the three best points, or none where Brent's tests
/// reject it: it leaves the bracket, or it is not under half the step before last, `e`.
fn parabolic_step(s: &State, e: f64) -> Option<f64> {
    let r = (s.x - s.w) * (s.fx - s.fv);
    let mut q = (s.x - s.v) * (s.fx - s.fw);
    let mut p = (s.x - s.v) * q - (s.x - s.w) * r;
    q = 2.0 * (q - r);
    if q > 0.0 {
        p = -p;
    } else {
        q = -q;
    }
    let inside = p.abs() < (0.5 * q * e).abs() && p > q * (s.a - s.x) && p < q * (s.b - s.x);
    inside.then(|| p / q)
}

/// The next step `d` and the step before it `e`: parabolic where Brent's tests accept it,
/// kept `tol` clear of the bracket ends, golden section otherwise.
fn next_step(s: &State, d: f64, e: f64, tol: f64) -> (f64, f64) {
    let xm = 0.5 * (s.a + s.b);
    let step = if e.abs() > tol {
        parabolic_step(s, e)
    } else {
        None
    };
    match step {
        None => {
            let golden = if s.x >= xm { s.a - s.x } else { s.b - s.x };
            (GOLDEN * golden, golden)
        }
        Some(step) => {
            let near_end = s.x + step - s.a < 2.0 * tol || s.b - s.x - step < 2.0 * tol;
            let d_next = if near_end {
                sign_or_one(xm - s.x) * tol
            } else {
                step
            };
            (d_next, d)
        }
    }
}

/// Takes the point `(u, fu)` into the bracket and the three best points.
fn accept(s: &mut State, u: f64, fu: f64) {
    if fu <= s.fx {
        if u >= s.x {
            s.a = s.x;
        } else {
            s.b = s.x;
        }
        s.v = s.w;
        s.fv = s.fw;
        s.w = s.x;
        s.fw = s.fx;
        s.x = u;
        s.fx = fu;
        return;
    }
    if u < s.x {
        s.a = u;
    } else {
        s.b = u;
    }
    if fu <= s.fw || s.w == s.x {
        s.v = s.w;
        s.fv = s.fw;
        s.w = u;
        s.fw = fu;
    } else if fu <= s.fv || s.v == s.x || s.v == s.w {
        s.v = u;
        s.fv = fu;
    }
}

/// The best point of a bracket and the next two, with the values of the function there.
pub struct Start {
    pub x: f64,
    pub fx: f64,
    pub w: f64,
    pub fw: f64,
    pub v: f64,
    pub fv: f64,
}

/// A point and the function's value at it.
#[derive(Clone, Copy, Debug)]
pub struct Point {
    pub x: f64,
    pub fx: f64,
}

/// The minimum of `f` on `[a, b]` to within `tol`, started from the three points of `start`,
/// in at most `max_evals` evaluations of `f`.
pub fn brent_minimum(
    f: &dyn Fn(f64) -> f64,
    a: f64,
    b: f64,
    start: Start,
    tol: f64,
    max_evals: usize,
) -> Point {
    let mut s = State {
        a,
        b,
        x: start.x,
        fx: start.fx,
        w: start.w,
        fw: start.fw,
        v: start.v,
        fv: start.fv,
    };
    let (mut d, mut e) = (0.0, b - a);
    for _ in 0..max_evals {
        if (s.x - 0.5 * (s.a + s.b)).abs() <= 2.0 * tol - 0.5 * (s.b - s.a) {
            break;
        }
        (d, e) = next_step(&s, d, e, tol);
        let u = s.x
            + if d.abs() >= tol {
                d
            } else {
                sign_or_one(d) * tol
            };
        accept(&mut s, u, f(u));
    }
    Point { x: s.x, fx: s.fx }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_local_minima_of_a_curve_include_its_ends_and_flat_runs() {
        assert_eq!(
            local_minima(&[1.0, 2.0, 1.0, 3.0, 4.0, 4.0, 2.0]),
            [0, 2, 6]
        );
        assert_eq!(local_minima(&[2.0, 2.0, 2.0]), [0, 1, 2]);
        assert!(local_minima(&[]).is_empty());
    }

    #[test]
    fn a_parabola_through_three_samples_reproduces_a_parabola() {
        let f = |x: f64| 2.0 * (x - 3.0) * (x - 3.0) + 1.0;
        let xs = [1.0, 2.5, 5.0];
        let ys = xs.map(f);
        let parabola = Parabola::through(&xs, &ys, 1);
        assert!(parabola.convex());
        assert!((parabola.vertex() - 3.0).abs() < 1e-12);
        assert!((parabola.at(4.2) - f(4.2)).abs() < 1e-12);
        let flat = Parabola::through(&[0.0, 1.0, 2.0], &[1.0, 1.0, 1.0], 1);
        assert_eq!(flat.vertex(), 1.0);
        assert!(!flat.convex());
    }

    #[test]
    fn brent_finds_the_minimum_of_a_smooth_curve_and_of_one_with_a_kink() {
        let smooth = |x: f64| (x - 1.7).powi(2) + 0.25 * (x - 1.7).powi(4);
        let start = |f: &dyn Fn(f64) -> f64, x: f64, w: f64, v: f64| Start {
            x,
            fx: f(x),
            w,
            fw: f(w),
            v,
            fv: f(v),
        };
        let found = brent_minimum(&smooth, 0.0, 4.0, start(&smooth, 1.5, 0.0, 4.0), 1e-9, 60);
        assert!((found.x - 1.7).abs() < 1e-7, "{}", found.x);
        let kink = |x: f64| (x - 2.2).abs();
        let found = brent_minimum(&kink, 0.0, 4.0, start(&kink, 2.0, 0.0, 4.0), 1e-9, 60);
        assert!((found.x - 2.2).abs() < 1e-7, "{}", found.x);
    }

    #[test]
    fn brent_stops_at_the_evaluation_limit() {
        let count = std::cell::Cell::new(0);
        let f = |x: f64| {
            count.set(count.get() + 1);
            (x - 1.0).powi(2)
        };
        let start = Start {
            x: 0.5,
            fx: 0.25,
            w: 0.0,
            fw: 1.0,
            v: 3.0,
            fv: 4.0,
        };
        brent_minimum(&f, 0.0, 3.0, start, 1e-300, 4);
        assert!(count.get() <= 4);
    }
}
