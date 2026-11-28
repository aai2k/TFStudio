//! Interpolation of tabulated optical constants between their sample points.
//!
//! Two rules, chosen per material:
//!
//! - PCHIP, the default for a table: a shape-preserving piecewise cubic whose
//!   slopes follow the local monotone construction of F. N. Fritsch and J. Butland,
//!   SIAM J. Sci. Stat. Comput. 5 (1984), 300-304.
//! - Linear: straight lines between points, which is how Essential Macleod and
//!   TFCalc evaluate a table. A material imported from either carries this rule so
//!   it reproduces the numbers computed there.
//!
//! Both hold the first and last sample outside the tabulated range. A point whose
//! wavelength or value is not a number is missing and is left out; it is never read
//! as zero. A wavelength that repeats keeps its last row.

use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Interpolation {
    #[default]
    Pchip,
    Linear,
}

impl Interpolation {
    /// The rule a record names: linear for "linear", PCHIP for anything else,
    /// including no name.
    pub fn from_name(name: Option<&str>) -> Interpolation {
        if name == Some("linear") {
            Interpolation::Linear
        } else {
            Interpolation::Pchip
        }
    }
}

/// One piece between two knots, in the offset `dx` from the left one:
/// `y + dx (slope + dx (quadratic + dx cubic))`. A linear piece has no curvature.
#[derive(Clone, Copy, Debug)]
struct Piece {
    slope: f64,
    quadratic: f64,
    cubic: f64,
}

/// A table of (x, y) read by one rule.
#[derive(Clone, Debug)]
pub struct Interpolator {
    rule: Interpolation,
    xs: Vec<f64>,
    ys: Vec<f64>,
    pieces: Vec<Piece>,
}

impl Interpolator {
    /// An interpolator over `points`, or `None` when none of them has a finite x
    /// and y.
    pub fn new(points: &[(f64, f64)], rule: Interpolation) -> Option<Interpolator> {
        let (xs, ys) = normalize(points)?;
        let pieces = match rule {
            Interpolation::Pchip => pchip_pieces(&xs, &ys),
            Interpolation::Linear => linear_pieces(&xs, &ys),
        };
        Some(Interpolator {
            rule,
            xs,
            ys,
            pieces,
        })
    }

    /// An interpolator over an extinction table, with every y below zero read as
    /// zero. A negative k in n + ik is gain, and a table that holds one (Essential
    /// Macleod's own materials and some refractiveindex.info tables carry a few,
    /// the residue of the fit that produced them) means k = 0 there. The curve is
    /// floored at the points, not at its output, so a piece's slopes agree with its
    /// values.
    pub fn extinction(points: &[(f64, f64)], rule: Interpolation) -> Option<Interpolator> {
        let floored: Vec<(f64, f64)> = points
            .iter()
            .map(|&(x, y)| (x, if y <= 0.0 { 0.0 } else { y }))
            .collect();
        Interpolator::new(&floored, rule)
    }

    pub fn rule(&self) -> Interpolation {
        self.rule
    }

    /// The sorted x of the table's points.
    pub fn knots(&self) -> &[f64] {
        &self.xs
    }

    /// The first and last x.
    pub fn extent(&self) -> [f64; 2] {
        [self.xs[0], self.xs[self.xs.len() - 1]]
    }

    /// The value at `x`: the first y below the table, the last above it, NaN for an
    /// x that is not finite.
    pub fn value(&self, x: f64) -> f64 {
        if !x.is_finite() {
            return f64::NAN;
        }
        let last = self.xs.len() - 1;
        if x <= self.xs[0] {
            return self.ys[0];
        }
        if x >= self.xs[last] {
            return self.ys[last];
        }
        let mut low = 0;
        let mut high = last;
        while high - low > 1 {
            let middle = (low + high) / 2;
            if self.xs[middle] <= x {
                low = middle;
            } else {
                high = middle;
            }
        }
        let dx = x - self.xs[low];
        let piece = &self.pieces[low];
        self.ys[low] + dx * (piece.slope + dx * (piece.quadratic + dx * piece.cubic))
    }
}

/// Which piece to read at an interior knot, where two pieces meet.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KnotSide {
    Left,
    Right,
}

/// A value with its first three derivatives, as [`Interpolator::sample`] reads
/// them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sample {
    pub value: f64,
    /// `f'`, `f''`, `f'''`.
    pub derivatives: [f64; 3],
    /// Inside the table, its ends included. Outside, the end value is held and has
    /// no slope.
    pub in_range: bool,
    /// At an interior knot, where a derivative that jumps has no single value.
    pub on_knot: bool,
}

impl Interpolator {
    /// The first three derivatives of piece `i` at offset `dx` from its left knot.
    fn piece_derivatives(&self, i: usize, dx: f64) -> [f64; 3] {
        let Some(piece) = self.pieces.get(i) else {
            return [0.0; 3];
        };
        match self.rule {
            Interpolation::Pchip => [
                piece.slope + dx * (2.0 * piece.quadratic + 3.0 * dx * piece.cubic),
                2.0 * piece.quadratic + 6.0 * dx * piece.cubic,
                6.0 * piece.cubic,
            ],
            Interpolation::Linear => [piece.slope, 0.0, 0.0],
        }
    }

    /// The value at `x` with its first three derivatives. Inside a piece they are
    /// that piece's. Exactly at an interior knot two pieces meet and a derivative
    /// that jumps has no single value, so the default is the mean of the two
    /// adjacent pieces, the limit of the symmetric difference quotient and the
    /// definition Essential Macleod's tabulated materials follow; `side` asks for
    /// one of the two instead. The value itself is the same either way. Outside the
    /// table the end value is held and every derivative is 0; a wavelength that is
    /// not finite gives NaN throughout.
    pub fn sample(&self, x: f64, side: Option<KnotSide>) -> Sample {
        if !x.is_finite() {
            return Sample {
                value: f64::NAN,
                derivatives: [f64::NAN; 3],
                in_range: false,
                on_knot: false,
            };
        }
        let last = self.xs.len() - 1;
        if x < self.xs[0] || x > self.xs[last] {
            let end = if x < self.xs[0] { 0 } else { last };
            return Sample {
                value: self.ys[end],
                derivatives: [0.0; 3],
                in_range: false,
                on_knot: false,
            };
        }
        let segment = if x >= self.xs[last] {
            last.saturating_sub(1)
        } else {
            self.segment_at(x)
        };
        let dx = x - self.xs[segment];
        if dx != 0.0 || segment == 0 {
            let value = match self.pieces.get(segment) {
                Some(piece) => {
                    self.ys[segment]
                        + dx * (piece.slope + dx * (piece.quadratic + dx * piece.cubic))
                }
                None => self.ys[segment],
            };
            return Sample {
                value,
                derivatives: self.piece_derivatives(segment, dx),
                in_range: true,
                on_knot: false,
            };
        }
        let left = self.piece_derivatives(segment - 1, self.xs[segment] - self.xs[segment - 1]);
        let right = self.piece_derivatives(segment, 0.0);
        let derivatives = match side {
            Some(KnotSide::Left) => left,
            Some(KnotSide::Right) => right,
            None => [
                (left[0] + right[0]) / 2.0,
                (left[1] + right[1]) / 2.0,
                (left[2] + right[2]) / 2.0,
            ],
        };
        Sample {
            value: self.ys[segment],
            derivatives,
            in_range: true,
            on_knot: true,
        }
    }

    /// The index of the piece `x` lies in, for `x` strictly inside the table.
    fn segment_at(&self, x: f64) -> usize {
        let mut low = 0;
        let mut high = self.xs.len() - 1;
        while high - low > 1 {
            let middle = (low + high) / 2;
            if self.xs[middle] <= x {
                low = middle;
            } else {
                high = middle;
            }
        }
        low
    }
}

/// The finite points sorted by x, a repeated x keeping its last y.
fn normalize(points: &[(f64, f64)]) -> Option<(Vec<f64>, Vec<f64>)> {
    let mut finite: Vec<(f64, f64)> = points
        .iter()
        .copied()
        .filter(|(x, y)| x.is_finite() && y.is_finite())
        .collect();
    finite.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal));
    let mut unique: Vec<(f64, f64)> = Vec::with_capacity(finite.len());
    for point in finite {
        match unique.last_mut() {
            Some(last) if last.0 == point.0 => *last = point,
            _ => unique.push(point),
        }
    }
    if unique.is_empty() {
        return None;
    }
    Some(unique.into_iter().unzip())
}

fn same_sign(a: f64, b: f64) -> bool {
    (a > 0.0 && b > 0.0) || (a < 0.0 && b < 0.0)
}

/// The slope at an end, from the three-point formula limited to keep the shape.
fn endpoint_slope(h0: f64, h1: f64, delta0: f64, delta1: f64) -> f64 {
    let mut slope = ((2.0 * h0 + h1) * delta0 - h0 * delta1) / (h0 + h1);
    if !same_sign(slope, delta0) {
        return 0.0;
    }
    if !same_sign(delta0, delta1) && slope.abs() > 3.0 * delta0.abs() {
        slope = 3.0 * delta0;
    }
    slope
}

fn widths_and_secants(xs: &[f64], ys: &[f64]) -> (Vec<f64>, Vec<f64>) {
    let widths: Vec<f64> = xs.windows(2).map(|w| w[1] - w[0]).collect();
    let secants = widths
        .iter()
        .zip(ys.windows(2))
        .map(|(h, y)| (y[1] - y[0]) / h)
        .collect();
    (widths, secants)
}

fn pchip_pieces(xs: &[f64], ys: &[f64]) -> Vec<Piece> {
    let count = xs.len();
    if count == 1 {
        return Vec::new();
    }
    let (widths, secants) = widths_and_secants(xs, ys);
    let mut slopes = vec![0.0; count];
    if count == 2 {
        slopes[0] = secants[0];
        slopes[1] = secants[0];
    } else {
        slopes[0] = endpoint_slope(widths[0], widths[1], secants[0], secants[1]);
        for i in 1..count - 1 {
            let left = secants[i - 1];
            let right = secants[i];
            slopes[i] = if same_sign(left, right) {
                let w1 = 2.0 * widths[i] + widths[i - 1];
                let w2 = widths[i] + 2.0 * widths[i - 1];
                (w1 + w2) / (w1 / left + w2 / right)
            } else {
                0.0
            };
        }
        slopes[count - 1] = endpoint_slope(
            widths[count - 2],
            widths[count - 3],
            secants[count - 2],
            secants[count - 3],
        );
    }
    (0..count - 1)
        .map(|i| {
            let h = widths[i];
            let delta = secants[i];
            Piece {
                slope: slopes[i],
                quadratic: (3.0 * delta - 2.0 * slopes[i] - slopes[i + 1]) / h,
                cubic: (slopes[i] + slopes[i + 1] - 2.0 * delta) / (h * h),
            }
        })
        .collect()
}

fn linear_pieces(xs: &[f64], ys: &[f64]) -> Vec<Piece> {
    let (_, secants) = widths_and_secants(xs, ys);
    secants
        .into_iter()
        .map(|slope| Piece {
            slope,
            quadratic: 0.0,
            cubic: 0.0,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pchip(points: &[(f64, f64)]) -> Interpolator {
        Interpolator::new(points, Interpolation::Pchip).unwrap()
    }

    #[test]
    fn a_value_at_a_knot_is_the_table_value() {
        let at = pchip(&[(400.0, 1.5), (500.0, 1.8), (650.0, 1.65), (800.0, 1.7)]);
        for (x, y) in [(400.0, 1.5), (500.0, 1.8), (650.0, 1.65), (800.0, 1.7)] {
            assert_eq!(at.value(x), y);
        }
    }

    #[test]
    fn outside_the_table_the_end_value_is_held() {
        let at = pchip(&[(400.0, 1.5), (800.0, 1.7)]);
        assert_eq!(at.value(0.0), 1.5);
        assert_eq!(at.value(1e6), 1.7);
        assert_eq!(at.extent(), [400.0, 800.0]);
    }

    #[test]
    fn two_points_are_a_straight_line() {
        let at = pchip(&[(400.0, 1.5), (600.0, 1.7)]);
        assert!((at.value(450.0) - 1.55).abs() < 1e-14);
        assert!((at.value(500.0) - 1.6).abs() < 1e-14);
    }

    #[test]
    fn one_point_is_a_constant() {
        for rule in [Interpolation::Pchip, Interpolation::Linear] {
            let at = Interpolator::new(&[(500.0, 1.6)], rule).unwrap();
            assert_eq!(
                [at.value(100.0), at.value(500.0), at.value(900.0)],
                [1.6; 3]
            );
        }
    }

    #[test]
    fn a_repeated_wavelength_keeps_its_last_row() {
        let at = pchip(&[(400.0, 1.4), (500.0, 1.5), (500.0, 1.6), (600.0, 1.7)]);
        assert_eq!(at.value(500.0), 1.6);
        assert_eq!(at.knots(), &[400.0, 500.0, 600.0]);
    }

    #[test]
    fn a_point_that_is_not_a_number_is_left_out() {
        let at = pchip(&[
            (400.0, 1.4),
            (f64::NAN, 1.5),
            (500.0, f64::NAN),
            (600.0, 1.6),
        ]);
        assert_eq!(at.knots(), &[400.0, 600.0]);
        assert!(
            Interpolator::new(
                &[(f64::NAN, 1.0), (1.0, f64::INFINITY)],
                Interpolation::Pchip
            )
            .is_none()
        );
        assert!(Interpolator::new(&[], Interpolation::Linear).is_none());
    }

    #[test]
    fn a_wavelength_that_is_not_finite_has_no_value() {
        let at = pchip(&[(400.0, 1.4), (600.0, 1.6)]);
        assert!(at.value(f64::NAN).is_nan());
        assert!(at.value(f64::INFINITY).is_nan());
    }

    #[test]
    fn pchip_does_not_overshoot_a_step() {
        let at = pchip(&[
            (400.0, 1.4),
            (500.0, 1.41),
            (510.0, 2.4),
            (520.0, 2.41),
            (800.0, 2.42),
        ]);
        for i in 0..=100 {
            let y = at.value(500.0 + 0.1 * f64::from(i));
            assert!((1.41..=2.4).contains(&y), "{y}");
        }
    }

    #[test]
    fn linear_is_the_secant() {
        let at = Interpolator::new(
            &[(400.0, 1.0), (500.0, 2.0), (700.0, 1.0)],
            Interpolation::Linear,
        )
        .unwrap();
        assert!((at.value(450.0) - 1.5).abs() < 1e-15);
        assert!((at.value(600.0) - 1.5).abs() < 1e-15);
    }

    #[test]
    fn extinction_reads_a_negative_point_as_zero() {
        let at = Interpolator::extinction(
            &[(400.0, 0.01), (500.0, -0.2), (600.0, 0.02)],
            Interpolation::Linear,
        )
        .unwrap();
        assert_eq!(at.value(500.0), 0.0);
        assert!((at.value(450.0) - 0.005).abs() < 1e-15);
    }

    #[test]
    fn the_rule_comes_from_its_name() {
        assert_eq!(
            Interpolation::from_name(Some("linear")),
            Interpolation::Linear
        );
        assert_eq!(
            Interpolation::from_name(Some("pchip")),
            Interpolation::Pchip
        );
        assert_eq!(
            Interpolation::from_name(Some("spline")),
            Interpolation::Pchip
        );
        assert_eq!(Interpolation::from_name(None), Interpolation::Pchip);
    }
}
