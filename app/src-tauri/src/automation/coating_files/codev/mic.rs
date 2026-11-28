use super::{MicRow, VALUES_PER_COMMAND};

// The pinned renderer's MIC rules reproduce CODE V 11.2 MPR tables.
// k uses held linear interpolation. n uses the documented three-term
// Hartmann curve for weak absorption and an end-parabola spline otherwise.
const HARTMANN_POWER: f64 = 1.2;
const HARTMANN_K_PER_N: f64 = 0.1;
const FAR_POLE_SPANS: f64 = 1e9;
pub(super) const LINE_MISS: f64 = 5e-7;

enum Piece {
    Parabola {
        x0: f64,
        x1: f64,
        y0: f64,
        slope: f64,
        quadratic: f64,
    },
    Hartmann {
        x0: f64,
        y0: f64,
        pole: f64,
        scale: f64,
    },
    Spline {
        x1: f64,
        span: f64,
        y0: f64,
        y1: f64,
        m0: f64,
        m1: f64,
    },
}

impl Piece {
    fn index(&self, t: f64) -> f64 {
        match *self {
            Self::Parabola {
                x0,
                x1,
                y0,
                slope,
                quadratic,
            } => y0 + (t - x0) * (slope + (t - x1) * quadratic),
            Self::Hartmann {
                x0,
                y0,
                pole,
                scale,
            } => y0 + scale * (hartmann_term(pole, t) - hartmann_term(pole, x0)),
            Self::Spline {
                x1,
                span,
                y0,
                y1,
                m0,
                m1,
            } => {
                let u = (x1 - t) / span;
                let v = 1.0 - u;
                u * y0 + v * y1 + ((u.powi(3) - u) * m0 + (v.powi(3) - v) * m1) * span * span / 6.0
            }
        }
    }

    fn bend(&self, t: f64) -> f64 {
        match *self {
            Self::Parabola { quadratic, .. } => 2.0 * quadratic,
            Self::Hartmann { pole, scale, .. } => {
                let p = HARTMANN_POWER;
                scale * p * (p + 1.0) * (t - pole).abs().powf(-p - 2.0)
            }
            Self::Spline {
                x1, span, m0, m1, ..
            } => {
                let u = (x1 - t) / span;
                u * m0 + (1.0 - u) * m1
            }
        }
    }

    fn bend_max(&self, lo: f64, hi: f64) -> f64 {
        if matches!(*self, Self::Hartmann { pole, .. } if pole >= lo && pole <= hi) {
            f64::INFINITY
        } else {
            self.bend(lo).abs().max(self.bend(hi).abs())
        }
    }
}

pub(super) struct Curve {
    rows: Vec<MicRow>,
    pieces: Vec<Piece>,
    hartmann: bool,
}

impl Curve {
    pub(super) fn new(rows: &[MicRow]) -> Option<Self> {
        let mut rows = rows.to_vec();
        rows.sort_by(|a, b| a[0].total_cmp(&b[0]));
        if rows.is_empty() || rows.windows(2).any(|pair| pair[0][0] == pair[1][0]) {
            return None;
        }
        let hartmann = rows.iter().all(|&[_, n, k]| k < HARTMANN_K_PER_N * n);
        let pieces = if rows.len() < 3 {
            Vec::new()
        } else if hartmann {
            rows.windows(3)
                .map(|rows| hartmann_piece(rows).unwrap_or_else(|| parabola(rows)))
                .collect()
        } else {
            spline(&rows)
        };
        Some(Self {
            rows,
            pieces,
            hartmann,
        })
    }

    pub(super) fn wavelengths(&self) -> impl Iterator<Item = f64> + '_ {
        self.rows.iter().map(|row| row[0])
    }

    pub(super) fn outside(&self, wavelength: f64) -> bool {
        wavelength < self.rows[0][0] || wavelength > self.rows[self.rows.len() - 1][0]
    }

    fn piece(&self, wavelength: f64) -> Option<&Piece> {
        let at = if self.hartmann {
            self.rows
                .partition_point(|row| row[0] < wavelength)
                .saturating_sub(2)
                .min(self.pieces.len().saturating_sub(1))
        } else {
            self.interval(wavelength)
        };
        self.pieces.get(at)
    }

    fn interval(&self, wavelength: f64) -> usize {
        self.rows
            .partition_point(|row| row[0] < wavelength)
            .saturating_sub(1)
            .min(self.rows.len().saturating_sub(2))
    }

    fn linear(&self, wavelength: f64, column: usize) -> f64 {
        let last = self.rows.len() - 1;
        if wavelength <= self.rows[0][0] {
            return self.rows[0][column];
        }
        if wavelength >= self.rows[last][0] {
            return self.rows[last][column];
        }
        let i = self.interval(wavelength);
        let left = self.rows[i];
        let right = self.rows[i + 1];
        left[column]
            + (wavelength - left[0]) / (right[0] - left[0]) * (right[column] - left[column])
    }

    pub(super) fn n(&self, wavelength: f64) -> f64 {
        if let Ok(i) = self
            .rows
            .binary_search_by(|row| row[0].total_cmp(&wavelength))
        {
            self.rows[i][1]
        } else {
            self.piece(wavelength).map_or_else(
                || self.linear(wavelength, 1),
                |piece| piece.index(wavelength),
            )
        }
    }

    pub(super) fn k(&self, wavelength: f64) -> f64 {
        self.linear(wavelength, 2)
    }

    pub(super) fn bend_max(&self, lo: f64, hi: f64) -> f64 {
        self.piece((lo + hi) / 2.0)
            .map_or(0.0, |piece| piece.bend_max(lo, hi))
    }
}

fn parabola(rows: &[MicRow]) -> Piece {
    let [x0, y0, _] = rows[0];
    let [x1, y1, _] = rows[1];
    let [x2, y2, _] = rows[2];
    let slope = (y1 - y0) / (x1 - x0);
    let quadratic = ((y2 - y1) / (x2 - x1) - slope) / (x2 - x0);
    Piece::Parabola {
        x0,
        x1,
        y0,
        slope,
        quadratic,
    }
}

fn hartmann_term(pole: f64, wavelength: f64) -> f64 {
    (wavelength - pole).abs().powf(-HARTMANN_POWER)
}

fn hartmann_piece(rows: &[MicRow]) -> Option<Piece> {
    let [x0, y0, _] = rows[0];
    let [x1, y1, _] = rows[1];
    let [x2, y2, _] = rows[2];
    let ratio = (y0 - y1) / (y1 - y2);
    if !ratio.is_finite() || ratio <= 0.0 {
        return None;
    }
    let below = ratio > (x1 - x0) / (x2 - x1);
    let pole_at = |s| if below { x0 - s } else { x2 + s };
    let miss = |s| {
        let a = pole_at(s);
        let g = |x| hartmann_term(a, x);
        let fit = (g(x0) - g(x1)) / (g(x1) - g(x2));
        if below { fit - ratio } else { ratio - fit }
    };
    let span = x2 - x0;
    let mut lo = span / FAR_POLE_SPANS;
    let mut hi = span * FAR_POLE_SPANS;
    if !(miss(lo) > 0.0 && miss(hi) < 0.0) {
        return None;
    }
    for _ in 0..200 {
        if hi / lo <= 1.0 + 1e-15 {
            break;
        }
        let mid = (lo * hi).sqrt();
        if miss(mid) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let pole = pole_at((lo * hi).sqrt());
    let scale = (y0 - y1) / (hartmann_term(pole, x0) - hartmann_term(pole, x1));
    Some(Piece::Hartmann {
        x0,
        y0,
        pole,
        scale,
    })
}

fn spline(rows: &[MicRow]) -> Vec<Piece> {
    let moments = spline_moments(rows);
    rows.windows(2)
        .enumerate()
        .map(|(i, pair)| Piece::Spline {
            x1: pair[1][0],
            span: pair[1][0] - pair[0][0],
            y0: pair[0][1],
            y1: pair[1][1],
            m0: moments[i],
            m1: moments[i + 1],
        })
        .collect()
}

fn spline_moments(rows: &[MicRow]) -> Vec<f64> {
    let n = rows.len();
    let span: Vec<_> = rows
        .windows(2)
        .map(|pair| pair[1][0] - pair[0][0])
        .collect();
    let mut lower = vec![0.0; n];
    let mut diag = vec![1.0; n];
    let mut upper = vec![0.0; n];
    let mut rhs = vec![0.0; n];
    upper[0] = -1.0;
    lower[n - 1] = -1.0;
    for i in 1..n - 1 {
        let left = span[i - 1];
        let right = span[i];
        lower[i] = left;
        diag[i] = 2.0 * (left + right);
        upper[i] = right;
        rhs[i] =
            6.0 * ((rows[i + 1][1] - rows[i][1]) / right - (rows[i][1] - rows[i - 1][1]) / left);
    }
    for i in 1..n {
        let f = lower[i] / diag[i - 1];
        diag[i] -= f * upper[i - 1];
        rhs[i] -= f * rhs[i - 1];
    }
    let mut moments = vec![0.0; n];
    moments[n - 1] = rhs[n - 1] / diag[n - 1];
    for i in (0..n - 1).rev() {
        moments[i] = (rhs[i] - upper[i] * moments[i + 1]) / diag[i];
    }
    moments
}

pub(super) fn pick_rows(rows: &[MicRow]) -> Vec<MicRow> {
    if rows.len() <= VALUES_PER_COMMAND {
        return rows.to_vec();
    }
    let mut kept = vec![0, rows.len() - 1];
    while kept.len() < VALUES_PER_COMMAND {
        let points: Vec<_> = kept.iter().map(|&i| rows[i]).collect();
        let Some(curve) = Curve::new(&points) else {
            return rows.to_vec();
        };
        let (mut at, mut worst) = (0, 0.0);
        for (i, &[wavelength, n, k]) in rows.iter().enumerate() {
            let error = (curve.n(wavelength) - n)
                .abs()
                .max((curve.k(wavelength) - k).abs());
            if error > worst {
                (at, worst) = (i, error);
            }
        }
        if worst <= LINE_MISS {
            break;
        }
        kept.push(at);
        kept.sort_unstable();
    }
    kept.into_iter().map(|i| rows[i]).collect()
}
