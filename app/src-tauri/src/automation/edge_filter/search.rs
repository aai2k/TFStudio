//! Five-layer lossless period with coincident s and p zone edges. Macleod, Thin-Film Optical
//! Filters, 5th ed., §7.2.2, pp. 216-218 (Eqs. 7.5-7.6), and §9.5.1, pp. 351-352
//! (Eqs. 9.21-9.25). The search follows the JavaScript Edge Filter's a grid and b brackets.

use std::{
    cmp::Ordering,
    f64::consts::{FRAC_PI_2, PI, TAU},
};

const POLARIZATIONS: [Pol; 2] = [Pol::S, Pol::P];
const INNER_SAMPLES: usize = 400;
const BISECTIONS: usize = 60;
const EDGE_TOLERANCE: f64 = 1e-7;
const G_STEP: f64 = 0.002;
const SIDE_PROBE: f64 = 1e-5;
const G_MIN: f64 = 0.05;
const G_MAX: f64 = 4.0;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Pass {
    Short,
    Long,
}

impl Pass {
    fn stop_direction(self) -> f64 {
        match self {
            Self::Short => -1.0,
            Self::Long => 1.0,
        }
    }
}

pub(super) struct Request {
    pub pass: Pass,
    pub lambda: f64,
    pub angle: f64,
    pub incident: f64,
    pub indices: [f64; 2],
    pub lower: f64,
    pub upper: f64,
    pub step: f64,
}

pub(super) struct Solution {
    pub outer: usize,
    pub a: f64,
    pub b: f64,
    pub c: Option<f64>,
    pub sigma: i32,
    pub zone_s: f64,
    pub zone_p: f64,
    pub pass_width: f64,
}

#[derive(Clone, Copy)]
enum Pol {
    S,
    P,
}

#[derive(Clone, Copy)]
struct Film {
    index: f64,
    cosine: f64,
}

impl Film {
    fn new(index: f64, incident: f64, rad: f64) -> Self {
        let index_squared = index * index;
        let incident_squared = incident * incident;
        let axial = incident * rad.cos();
        let axial_squared = axial * axial;
        let room = incident_squared - 2.0 * axial_squared;
        let difference = (index - incident) * (index + incident);
        // Use the axial expression near the critical angle, as the optical kernel does.
        let cosine_squared = if room > 0.0
            && (index_squared - incident_squared).abs() < room
            && difference.abs() < room
        {
            divide(difference + axial_squared, index_squared)
        } else {
            let sine = divide(incident * rad.sin(), index);
            1.0 - sine * sine
        };
        Self {
            index,
            cosine: (cosine_squared * cosine_squared).sqrt().sqrt(),
        }
    }

    fn at(self, coefficient: f64, g: f64, pol: Pol) -> Matrix {
        self.matrix(coefficient / (4.0 * self.index), g, pol)
    }

    fn matrix(self, thickness: f64, g: f64, pol: Pol) -> Matrix {
        let wave_number = TAU / (1.0 / g);
        let phase = self.index * (wave_number * thickness) * self.cosine;
        let sin = phase.sin();
        let cos = phase.cos();
        let admittance = match pol {
            Pol::S => self.index * self.cosine,
            Pol::P => divide(self.index, self.cosine),
        };
        Matrix {
            a: cos,
            b: -divide(sin, admittance),
            c: -(admittance * sin),
            d: cos,
        }
    }
}

// The real part of division with real operands in the optical kernel.
fn divide(x: f64, y: f64) -> f64 {
    x * y / (y * y)
}

// The off-diagonal entries carry an implicit i. A product of two off-diagonal entries
// therefore subtracts in a diagonal entry, as in the complex characteristic matrix.
#[derive(Clone, Copy)]
struct Matrix {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
}

impl Matrix {
    fn times(self, right: Self) -> Self {
        Self {
            a: self.a * right.a - self.b * right.c,
            b: self.a * right.b + self.b * right.d,
            c: self.c * right.a + self.d * right.c,
            d: self.d * right.d - self.c * right.b,
        }
    }
}

#[derive(Clone, Copy)]
struct Period {
    outer: Film,
    inner: Film,
    a: f64,
    b: f64,
    c: f64,
}

impl Period {
    fn n11(self, g: f64, pol: Pol) -> f64 {
        let outer = self.outer.at(self.a, g, pol);
        let inner = self.inner.at(self.b, g, pol);
        let centre = self.outer.at(self.c, g, pol);
        outer.times(inner).times(centre).times(inner).times(outer).a
    }

    fn centre_terms(self, pol: Pol) -> (f64, f64) {
        let outer = self.outer.at(self.a, 1.0, pol);
        let inner = self.inner.at(self.b, 1.0, pol);
        let left = outer.times(inner);
        let right = inner.times(outer);
        let quarter_wave =
            self.outer
                .matrix(1.0 / (4.0 * self.outer.index * self.outer.cosine), 1.0, pol);
        (left.times(right).a, left.times(quarter_wave).times(right).a)
    }

    fn centre_solution(self) -> (f64, f64) {
        let (ps, qs) = self.centre_terms(Pol::S);
        let (pp, qp) = self.centre_terms(Pol::P);
        let determinant = ps * qp - qs * pp;
        ((qp - qs) / determinant, (ps - pp) / determinant)
    }

    fn excess(self, g: f64, pol: Pol) -> f64 {
        self.n11(g, pol).abs() - 1.0
    }

    fn on_edge(self, pass: Pass, sigma: f64) -> bool {
        let stop = pass.stop_direction();
        POLARIZATIONS.into_iter().all(|pol| {
            (self.n11(1.0, pol) - sigma).abs() < EDGE_TOLERANCE
                && self.excess(1.0 + stop * SIDE_PROBE, pol) > 0.0
                && self.excess(1.0 - stop * SIDE_PROBE, pol) < 0.0
        })
    }

    fn solution(self, outer: usize, sigma: i32, request: &Request) -> Solution {
        let direction = request.pass.stop_direction();
        let width = |crossing: Option<f64>| {
            crossing.map_or(f64::INFINITY, |g| {
                (request.lambda / g - request.lambda).abs()
            })
        };
        let zone = |pol| width(walk_to(|g| self.excess(g, pol), direction));
        let any_zone = |g| self.excess(g, Pol::S).max(self.excess(g, Pol::P));
        Solution {
            outer,
            a: self.a,
            b: self.b,
            c: (request.angle != 0.0).then_some(self.c),
            sigma,
            zone_s: zone(Pol::S),
            zone_p: zone(Pol::P),
            pass_width: width(walk_to(any_zone, -direction)),
        }
    }
}

fn sign(x: f64) -> f64 {
    if x == 0.0 { x } else { x.signum() }
}

fn bisect(f: impl Fn(f64) -> f64, mut lo: f64, mut hi: f64, mut f_lo: f64) -> f64 {
    for _ in 0..BISECTIONS {
        let mid = (lo + hi) / 2.0;
        let value = f(mid);
        if sign(value) == sign(f_lo) {
            lo = mid;
            f_lo = value;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}

fn inner_roots(period: Period) -> Vec<f64> {
    let span = 2.0 / period.inner.cosine;
    let f = |b| {
        let (x, y) = Period { b, ..period }.centre_solution();
        x * x + y * y - 1.0
    };
    let mut roots = Vec::new();
    let mut previous = (0.0, f64::NAN);
    for sample in 1..INNER_SAMPLES {
        let b = span * sample as f64 / INNER_SAMPLES as f64;
        let value = f(b);
        if value.is_finite() && previous.1.is_finite() && sign(value) != sign(previous.1) {
            roots.push(bisect(f, previous.0, b, previous.1));
        }
        previous = (b, value);
    }
    roots
}

fn walk_to(f: impl Fn(f64) -> f64, direction: f64) -> Option<f64> {
    let mut previous = 1.0 + direction * SIDE_PROBE;
    let mut previous_value = f(previous);
    for sample in 1.. {
        let g = 1.0 + direction * sample as f64 * G_STEP;
        if !(G_MIN..=G_MAX).contains(&g) {
            break;
        }
        let value = f(g);
        if sign(value) != sign(previous_value) {
            return Some(bisect(f, previous, g, previous_value));
        }
        previous = g;
        previous_value = value;
    }
    None
}

fn periods_at(period: Period, outer: usize, request: &Request, solutions: &mut Vec<Solution>) {
    for b in inner_roots(period) {
        let period = Period { b, ..period };
        let (x, y) = period.centre_solution();
        for sigma in [1, -1] {
            let s = f64::from(sigma);
            let gamma = (s * y).atan2(s * x);
            let gamma = if gamma <= 0.0 { gamma + TAU } else { gamma };
            let period = Period {
                c: gamma / (FRAC_PI_2 * period.outer.cosine),
                ..period
            };
            if period.on_edge(request.pass, s) {
                solutions.push(period.solution(outer, sigma, request));
            }
        }
    }
}

fn quarter_wave(request: &Request) -> Vec<Solution> {
    let low = if request.indices[0] < request.indices[1] {
        0
    } else {
        1
    };
    let first = if request.pass == Pass::Short {
        low
    } else {
        1 - low
    };
    [first, 1 - first]
        .into_iter()
        .map(|order| {
            let outer = Film {
                index: request.indices[order],
                cosine: 1.0,
            };
            let inner = Film {
                index: request.indices[1 - order],
                cosine: 1.0,
            };
            let f = |scale| {
                let outer = outer.at(scale / 2.0, 1.0, Pol::S);
                outer.times(inner.at(scale, 1.0, Pol::S)).times(outer).a + 1.0
            };
            let bracket = if request.pass == Pass::Short {
                2.0
            } else {
                0.0
            };
            let scale = bisect(f, 1.0, bracket, f(1.0));
            Period {
                outer,
                inner,
                a: scale / 2.0,
                b: scale,
                c: scale,
            }
            .solution(order, -1, request)
        })
        .collect()
}

pub(super) fn search_with_progress(
    request: &Request,
    progress: impl Fn(usize, usize) -> bool,
) -> Vec<Solution> {
    if request.angle == 0.0 {
        return if progress(0, 1) {
            quarter_wave(request)
        } else {
            Vec::new()
        };
    }
    let rad = request.angle * PI / 180.0;
    let films = request
        .indices
        .map(|index| Film::new(index, request.incident, rad));
    let count = ((request.upper - request.lower) / request.step + 1e-9).floor() as usize + 1;
    let mut solutions = Vec::new();
    for step in 0..count {
        if !progress(step, count) {
            return Vec::new();
        }
        let a = request.lower + step as f64 * request.step;
        for outer in 0..2 {
            let period = Period {
                outer: films[outer],
                inner: films[1 - outer],
                a,
                b: 0.0,
                c: 0.0,
            };
            periods_at(period, outer, request, &mut solutions);
        }
    }
    progress(count, count);
    solutions.sort_by(|x, y| {
        let band = y.zone_s.min(y.zone_p) - x.zone_s.min(x.zone_p);
        let score = if band == 0.0 {
            y.pass_width - x.pass_width
        } else {
            band
        };
        score.partial_cmp(&0.0).unwrap_or(Ordering::Equal)
    });
    solutions
}

#[cfg(test)]
fn search(request: &Request) -> Vec<Solution> {
    search_with_progress(request, |_, _| true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> Request {
        Request {
            pass: Pass::Short,
            lambda: 650.0,
            angle: 45.0,
            incident: 1.0,
            indices: [1.456_534_973_640_140_5, 2.463_387_849_169_861_5],
            lower: 0.1,
            upper: 1.0,
            step: 0.05,
        }
    }

    #[test]
    fn reproduces_the_ranked_oblique_search_reference() {
        let solutions = search(&request());
        assert_eq!(solutions.len(), 76);
        let best = &solutions[0];
        assert_eq!((best.outer, best.sigma), (1, -1));
        let got = [
            best.a,
            best.b,
            best.c.unwrap(),
            best.zone_s,
            best.zone_p,
            best.pass_width,
        ];
        let want = [
            0.15,
            0.602_856_982_367_652_8,
            0.772_428_323_217_893,
            126.695_664_077_716_97,
            89.272_870_671_126_61,
            246.688_560_234_816_58,
        ];
        for (actual, expected) in got.into_iter().zip(want) {
            assert!((actual - expected).abs() < 1e-9, "{actual} vs {expected}");
        }
    }

    #[test]
    fn canceled_search_stops_after_the_requested_a_value() {
        let observed = std::cell::RefCell::new(Vec::new());
        let result = search_with_progress(&request(), |done, total| {
            observed.borrow_mut().push((done, total));
            done < 2
        });
        assert!(result.is_empty());
        let observed = observed.into_inner();
        assert_eq!(
            observed.iter().map(|(done, _)| *done).collect::<Vec<_>>(),
            vec![0, 1, 2]
        );
        assert!(observed.iter().all(|(_, total)| *total > 2));
    }

    #[test]
    fn longwave_at_normal_incidence_keeps_the_unbounded_pass_region() {
        let results = search(&Request {
            pass: Pass::Long,
            angle: 0.0,
            ..request()
        });
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].outer, 1);
        assert!(
            results
                .iter()
                .all(|solution| solution.c.is_none() && solution.pass_width == f64::INFINITY)
        );
        assert!((results[0].zone_s - 184.477_086_682_911_2).abs() < 1e-9);
    }
}
