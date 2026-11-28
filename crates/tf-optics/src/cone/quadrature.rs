//! Gauss-Legendre and Clenshaw-Curtis nodes and weights.
//!
//! Clenshaw-Curtis: the n + 1 Chebyshev points cos(k pi / n), exact to degree n. For an
//! integrand analytic near the interval, which a resonance close to the real axis makes the
//! usual case for a cone average, it converges at the same rate per point as Gauss-Legendre
//! (L. N. Trefethen, "Is Gauss quadrature better than Clenshaw-Curtis?", SIAM Review 50, 67
//! (2008)), and its points for n are a subset of those for 2n, so comparing n with 2n costs only
//! the new points.
//!
//! Gauss-Legendre: Newton iteration on the Legendre polynomial P_n, exact for polynomials up to
//! degree 2n - 1.

use std::f64::consts::PI;

/// Nodes and weights on [-1, 1].
pub(crate) struct Rule {
    pub x: Vec<f64>,
    pub w: Vec<f64>,
}

fn gcd(a: usize, b: usize) -> usize {
    if b == 0 { a } else { gcd(b, a % b) }
}

/// cos(k pi / n) from k / n in lowest terms, so the same point is the same double whichever n it
/// is computed for.
fn chebyshev_point(k: usize, n: usize) -> f64 {
    if k == 0 {
        return 1.0;
    }
    let g = gcd(k, n);
    ((k / g) as f64 * PI / (n / g) as f64).cos()
}

/// The weight of interior point `i` (0 < i < n): 2 / n times one minus the cosine series of
/// `clencurt` at theta = i pi / n (Trefethen, Spectral Methods in MATLAB, SIAM 2000).
fn interior_weight(n: usize, i: usize) -> f64 {
    let theta = PI * i as f64 / n as f64;
    let even = n.is_multiple_of(2);
    let last = if even { n / 2 - 1 } else { (n - 1) / 2 };
    let mut v = 1.0;
    for j in 1..=last {
        let j = j as f64;
        v -= 2.0 * (2.0 * j * theta).cos() / (4.0 * j * j - 1.0);
    }
    if even {
        let n = n as f64;
        v -= (n * theta).cos() / (n * n - 1.0);
    }
    2.0 * v / n as f64
}

/// Clenshaw-Curtis nodes and weights on [-1, 1], n >= 1: x[k] = cos(k pi / n), k = 0..=n.
pub(crate) fn clenshaw_curtis(n: usize) -> Rule {
    let x = (0..=n).map(|k| chebyshev_point(k, n)).collect();
    let mut w = vec![0.0; n + 1];
    let end = if n.is_multiple_of(2) {
        1.0 / (n * n - 1) as f64
    } else {
        1.0 / (n * n) as f64
    };
    w[0] = end;
    w[n] = end;
    for (i, weight) in w.iter_mut().enumerate().take(n).skip(1) {
        *weight = interior_weight(n, i);
    }
    Rule { x, w }
}

/// Gauss-Legendre nodes and weights on [-1, 1], ascending.
pub(crate) fn gauss_legendre(n: usize) -> Rule {
    if n < 1 {
        return Rule {
            x: vec![0.0],
            w: vec![2.0],
        };
    }
    let mut x = vec![0.0; n];
    let mut w = vec![0.0; n];
    for i in 0..n.div_ceil(2) {
        // The Chebyshev-like first guess for the i-th root.
        let mut z = (PI * (i as f64 + 0.75) / (n as f64 + 0.5)).cos();
        let mut derivative;
        loop {
            let (mut p1, mut p2) = (1.0, 0.0);
            for j in 0..n {
                let p3 = p2;
                p2 = p1;
                let j = j as f64;
                p1 = ((2.0 * j + 1.0) * z * p2 - j * p3) / (j + 1.0);
            }
            derivative = n as f64 * (z * p1 - p2) / (z * z - 1.0);
            let previous = z;
            z = previous - p1 / derivative;
            if (z - previous).abs() <= 1e-15 {
                break;
            }
        }
        x[i] = -z;
        x[n - 1 - i] = z;
        let weight = 2.0 / ((1.0 - z * z) * derivative * derivative);
        w[i] = weight;
        w[n - 1 - i] = weight;
    }
    Rule { x, w }
}

/// The Gauss-Legendre rule of `n` points mapped from [-1, 1] to [a, b].
pub(crate) fn gauss_legendre_on(a: f64, b: f64, n: usize) -> Rule {
    let rule = gauss_legendre(n);
    let half = (b - a) / 2.0;
    let mid = (a + b) / 2.0;
    Rule {
        x: rule.x.iter().map(|x| mid + half * x).collect(),
        w: rule.w.iter().map(|w| w * half).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clenshaw_curtis_integrates_polynomials_up_to_its_degree() {
        for n in [2, 3, 8, 15, 30] {
            let rule = clenshaw_curtis(n);
            // The integral of x^d over [-1, 1] is 2 / (d + 1) for even d, 0 for odd.
            for d in 0..=n {
                let sum: f64 = rule
                    .x
                    .iter()
                    .zip(&rule.w)
                    .map(|(x, w)| w * x.powi(d as i32))
                    .sum();
                let exact = if d % 2 == 0 {
                    2.0 / (d as f64 + 1.0)
                } else {
                    0.0
                };
                assert!(
                    (sum - exact).abs() < 1e-14,
                    "n = {n}, degree {d}: {sum} against {exact}"
                );
            }
        }
    }

    #[test]
    fn a_chebyshev_point_is_the_same_double_for_n_and_2n() {
        let coarse = clenshaw_curtis(15);
        let fine = clenshaw_curtis(30);
        for k in 0..=15 {
            assert_eq!(coarse.x[k].to_bits(), fine.x[2 * k].to_bits());
        }
    }

    #[test]
    fn gauss_legendre_integrates_polynomials_up_to_twice_its_count() {
        for n in [1, 2, 5, 16] {
            let rule = gauss_legendre(n);
            for d in 0..2 * n {
                let sum: f64 = rule
                    .x
                    .iter()
                    .zip(&rule.w)
                    .map(|(x, w)| w * x.powi(d as i32))
                    .sum();
                let exact = if d % 2 == 0 {
                    2.0 / (d as f64 + 1.0)
                } else {
                    0.0
                };
                assert!((sum - exact).abs() < 1e-14, "n = {n}, degree {d}");
            }
        }
    }
}
