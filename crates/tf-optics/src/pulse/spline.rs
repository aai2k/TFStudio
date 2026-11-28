//! Cubic spline with not-a-knot end conditions.
//!
//! The third derivative is continuous across the second and the second-to-last knots, which
//! makes the first two and the last two pieces one cubic each. A cubic is therefore
//! reproduced exactly, so a tabulated spectral phase that is a GDD and a TOD reads back as
//! that GDD and TOD, with no end condition forcing the curvature to zero. C. de Boor, A
//! Practical Guide to Splines, rev. ed. (2001), chapter IV.
//!
//! The unknowns are the second derivatives M at the knots. The interior equations are
//! `h(i-1) M(i-1) + 2 (h(i-1) + h(i)) M(i) + h(i) M(i+1) = 6 (s(i) - s(i-1))`, with h the
//! knot spacings and s the secants; the two end conditions eliminate M at the first and last
//! knots, leaving a tridiagonal system. Outside the knots the end pieces are extended. Two
//! points give a line and three a parabola.

/// A spline through points of strictly increasing x.
pub struct NotAKnotSpline {
    xs: Vec<f64>,
    ys: Vec<f64>,
    h: Vec<f64>,
    s: Vec<f64>,
    m: Vec<f64>,
}

/// A value and its first three derivatives.
#[derive(Clone, Copy, Debug)]
pub struct Jet3 {
    pub value: f64,
    pub derivatives: [f64; 3],
}

fn solve_tridiagonal(lower: &[f64], diagonal: &[f64], upper: &[f64], right: &[f64]) -> Vec<f64> {
    let size = diagonal.len();
    let mut c = vec![0.0; size];
    let mut d = vec![0.0; size];
    c[0] = upper[0] / diagonal[0];
    d[0] = right[0] / diagonal[0];
    for i in 1..size {
        let denominator = diagonal[i] - lower[i] * c[i - 1];
        c[i] = upper[i] / denominator;
        d[i] = (right[i] - lower[i] * d[i - 1]) / denominator;
    }
    let mut solution = vec![0.0; size];
    solution[size - 1] = d[size - 1];
    for i in (0..size - 1).rev() {
        solution[i] = d[i] - c[i] * solution[i + 1];
    }
    solution
}

/// Second derivatives at the knots under not-a-knot ends; needs four or more points.
fn knot_curvatures(h: &[f64], s: &[f64]) -> Vec<f64> {
    let n = h.len() + 1;
    let unknowns = n - 2;
    let mut lower = vec![0.0; unknowns];
    let mut diagonal = vec![0.0; unknowns];
    let mut upper = vec![0.0; unknowns];
    let mut right = vec![0.0; unknowns];
    for i in 1..=n - 2 {
        lower[i - 1] = h[i - 1];
        diagonal[i - 1] = 2.0 * (h[i - 1] + h[i]);
        upper[i - 1] = h[i];
        right[i - 1] = 6.0 * (s[i] - s[i - 1]);
    }
    // M0 = M1 + (h0/h1)(M1 - M2), folded into the first equation.
    diagonal[0] += h[0] + h[0] * h[0] / h[1];
    upper[0] -= h[0] * h[0] / h[1];
    // M(n-1) = M(n-2) + (h(n-2)/h(n-3))(M(n-2) - M(n-3)), folded into the last.
    let a = h[n - 3];
    let b = h[n - 2];
    diagonal[unknowns - 1] += b + b * b / a;
    lower[unknowns - 1] -= b * b / a;
    let inner = solve_tridiagonal(&lower, &diagonal, &upper, &right);
    let first = inner[0] + (h[0] / h[1]) * (inner[0] - inner[1]);
    let last = inner[unknowns - 1] + (b / a) * (inner[unknowns - 1] - inner[unknowns - 2]);
    let mut all = Vec::with_capacity(n);
    all.push(first);
    all.extend(inner);
    all.push(last);
    all
}

/// Second derivatives for two or three points: a line, or the parabola through them.
fn low_order_curvatures(h: &[f64], s: &[f64]) -> Vec<f64> {
    if h.len() == 1 {
        return vec![0.0, 0.0];
    }
    let curvature = 2.0 * (s[1] - s[0]) / (h[0] + h[1]);
    vec![curvature; 3]
}

impl NotAKnotSpline {
    /// The spline through `points`, strictly increasing in x, at least two of them.
    pub fn new(points: &[(f64, f64)]) -> NotAKnotSpline {
        assert!(points.len() >= 2, "a spline needs at least two points");
        let xs: Vec<f64> = points.iter().map(|p| p.0).collect();
        let ys: Vec<f64> = points.iter().map(|p| p.1).collect();
        let h: Vec<f64> = xs.windows(2).map(|w| w[1] - w[0]).collect();
        let s: Vec<f64> = h
            .iter()
            .enumerate()
            .map(|(i, width)| (ys[i + 1] - ys[i]) / width)
            .collect();
        let m = if xs.len() >= 4 {
            knot_curvatures(&h, &s)
        } else {
            low_order_curvatures(&h, &s)
        };
        NotAKnotSpline { xs, ys, h, s, m }
    }

    fn piece_at(&self, x: f64) -> usize {
        let count = self.xs.len();
        let (mut lo, mut hi) = (0, count - 1);
        while hi - lo > 1 {
            let mid = (lo + hi) >> 1;
            if self.xs[mid] <= x {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        lo.min(count - 2)
    }

    /// The value and the first three derivatives at `x`.
    pub fn derivatives_at(&self, x: f64) -> Jet3 {
        let i = self.piece_at(x);
        let dx = x - self.xs[i];
        let (h, m0, m1) = (self.h[i], self.m[i], self.m[i + 1]);
        let slope = self.s[i] - h * (2.0 * m0 + m1) / 6.0;
        let jerk = (m1 - m0) / h;
        Jet3 {
            value: self.ys[i] + dx * (slope + dx * (m0 / 2.0 + dx * jerk / 6.0)),
            derivatives: [slope + dx * (m0 + dx * jerk / 2.0), m0 + dx * jerk, jerk],
        }
    }

    /// The value at `x`.
    pub fn value(&self, x: f64) -> f64 {
        self.derivatives_at(x).value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cubic_is_read_back_exactly_with_its_derivatives() {
        let f = |x: f64| 1.0 + 2.0 * x - 3.0 * x * x + 0.5 * x * x * x;
        let points: Vec<(f64, f64)> = [-2.0, -1.3, -0.4, 0.1, 0.9, 2.2, 3.1]
            .iter()
            .map(|&x| (x, f(x)))
            .collect();
        let spline = NotAKnotSpline::new(&points);
        for x in [-2.5, -1.0, 0.0, 0.5, 2.0, 3.5] {
            let jet = spline.derivatives_at(x);
            assert!((jet.value - f(x)).abs() < 1e-11, "value at {x}");
            let slope = 2.0 - 6.0 * x + 1.5 * x * x;
            assert!((jet.derivatives[0] - slope).abs() < 1e-10, "slope at {x}");
            assert!(
                (jet.derivatives[1] - (-6.0 + 3.0 * x)).abs() < 1e-9,
                "curvature at {x}"
            );
            assert!((jet.derivatives[2] - 3.0).abs() < 1e-8, "jerk at {x}");
        }
    }

    #[test]
    fn two_points_give_a_line_and_three_a_parabola() {
        let line = NotAKnotSpline::new(&[(0.0, 1.0), (2.0, 5.0)]);
        assert!((line.value(1.0) - 3.0).abs() < 1e-15);
        let parabola = NotAKnotSpline::new(&[(0.0, 0.0), (1.0, 1.0), (2.0, 4.0)]);
        assert!((parabola.value(1.5) - 2.25).abs() < 1e-14);
    }
}
