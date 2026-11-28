//! The spectrum locus, dominant and complementary wavelength with excitation purity,
//! and the Planckian locus.

use crate::spaces::{Xy, Xyz};
use crate::tables::{Observer, cmf_table, planck};

/// One point of the spectrum locus: the chromaticity of a monochromatic stimulus.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocusPoint {
    pub lambda_nm: f64,
    pub x: f64,
    pub y: f64,
}

/// The spectrum locus of `observer`, 380 to 780 nm at 5 nm: the chromaticities of the
/// monochromatic stimuli, the horseshoe a chromaticity diagram is drawn inside. The two
/// ends are joined by the purple line.
pub fn spectrum_locus(observer: Observer) -> Vec<LocusPoint> {
    cmf_table(observer)
        .iter()
        .map(|&[lambda_nm, x, y, z]| {
            let s = x + y + z;
            LocusPoint {
                lambda_nm,
                x: if s > 0.0 { x / s } else { 0.0 },
                y: if s > 0.0 { y / s } else { 0.0 },
            }
        })
        .collect()
}

/// Where a ray from the white point first meets the locus.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RayHit {
    /// The wavelength at the hit, interpolated along the segment.
    pub lambda_nm: f64,
    /// The ray parameter, in units of the ray's direction vector.
    pub s: f64,
    /// The distance from the white point.
    pub distance: f64,
    /// The segment of the polyline the ray crosses: the one from point `segment` to the next.
    pub segment: usize,
}

/// The first crossing of the ray `W + s v`, `s > 0`, with the polyline `locus`, or `None`
/// where it misses every segment.
pub fn locus_ray_hit(locus: &[LocusPoint], wx: f64, wy: f64, vx: f64, vy: f64) -> Option<RayHit> {
    let mut best: Option<RayHit> = None;
    for (segment, pair) in locus.windows(2).enumerate() {
        let (a, b) = (pair[0], pair[1]);
        let (ex, ey) = (b.x - a.x, b.y - a.y);
        let den = vx * ey - vy * ex;
        if den.abs() < 1e-12 {
            continue;
        }
        let s = ((a.x - wx) * ey - (a.y - wy) * ex) / den;
        let u = ((a.x - wx) * vy - (a.y - wy) * vx) / den;
        if s > 1e-9 && (-1e-6..=1.0 + 1e-6).contains(&u) {
            let lambda_nm = a.lambda_nm + u * (b.lambda_nm - a.lambda_nm);
            let (px, py) = (wx + s * vx, wy + s * vy);
            let hit = RayHit {
                lambda_nm,
                s,
                distance: (px - wx).hypot(py - wy),
                segment,
            };
            if best.is_none_or(|b| s < b.s) {
                best = Some(hit);
            }
        }
    }
    best
}

/// Dominant or complementary wavelength and excitation purity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dominant {
    /// The dominant wavelength in nm: where the ray from the white through the sample
    /// meets the locus.
    pub dominant_nm: Option<f64>,
    /// The complementary wavelength, where that ray leaves through the purple line and
    /// the opposite ray meets the locus.
    pub complementary_nm: Option<f64>,
    /// `|W S| / |W L|` for `L` the hit, or the point on the purple line for a
    /// complementary colour.
    pub purity: f64,
}

/// Dominant or complementary wavelength and excitation purity, Macleod section 12.2: a
/// ray from the white point `white` through the sample `xy`, and its first crossing of
/// the locus gives the dominant wavelength, the purity being `|WS|` over the distance
/// from the white to that crossing. A ray that leaves through the purple line has the
/// complementary wavelength, from the opposite ray, and the purity is `|WS|` over the
/// distance to the purple line (Eq. 12.6, p. 462).
pub fn dominant_wavelength(xy: Xy, white: Xy, observer: Observer) -> Dominant {
    let locus = spectrum_locus(observer);
    let (dx, dy) = (xy.x - white.x, xy.y - white.y);
    let sample_distance = dx.hypot(dy);
    let none = Dominant {
        dominant_nm: None,
        complementary_nm: None,
        purity: 0.0,
    };
    if sample_distance < 1e-9 {
        return none;
    }
    if let Some(hit) = locus_ray_hit(&locus, white.x, white.y, dx, dy) {
        return Dominant {
            dominant_nm: Some(hit.lambda_nm),
            complementary_nm: None,
            purity: if hit.distance > 0.0 {
                sample_distance / hit.distance
            } else {
                0.0
            },
        };
    }
    let backward = locus_ray_hit(&locus, white.x, white.y, -dx, -dy);
    let purple_line = [locus[0], locus[locus.len() - 1]];
    let purple = locus_ray_hit(&purple_line, white.x, white.y, dx, dy);
    match backward {
        Some(hit) => Dominant {
            dominant_nm: None,
            complementary_nm: Some(hit.lambda_nm),
            purity: match purple {
                Some(p) if p.distance > 0.0 => sample_distance / p.distance,
                _ => 0.0,
            },
        },
        None => none,
    }
}

/// The derivatives in x and y of what [`dominant_wavelength`] gives: each a pair
/// `[d/dx, d/dy]`, 0 for a wavelength the colour has none of (the dominant one of a purple,
/// the complementary one of any other colour, everything at the white).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DominantSlopes {
    pub dominant: [f64; 2],
    pub complementary: [f64; 2],
    pub purity: [f64; 2],
}

/// The derivatives of the wavelength and of the ray parameter `s` in the direction `v` of the
/// ray at its crossing `hit` of its segment of `locus`. The crossing solves `W + s v = A + u e`
/// for `s` and `u`, `e` the segment from `A` to `B`: `s = K / D` and `u = M / D`, with
/// `D = v x e`, `K = (A - W) x e` and `M = (A - W) x v`, and the wavelength is
/// `lambda_A + u (lambda_B - lambda_A)`.
fn hit_slopes(locus: &[LocusPoint], white: Xy, v: [f64; 2], hit: &RayHit) -> ([f64; 2], [f64; 2]) {
    let (a, b) = (locus[hit.segment], locus[hit.segment + 1]);
    let (ex, ey) = (b.x - a.x, b.y - a.y);
    let (px, py) = (a.x - white.x, a.y - white.y);
    let d = v[0] * ey - v[1] * ex;
    let k = px * ey - py * ex;
    let m = px * v[1] - py * v[0];
    let d2 = d * d;
    let span = b.lambda_nm - a.lambda_nm;
    (
        [
            span * (-py * d - m * ey) / d2,
            span * (px * d + m * ex) / d2,
        ],
        [-k * ey / d2, k * ex / d2],
    )
}

/// The purity is `1 / s`, `s` the ray parameter at the hit.
fn purity_slope(s: f64, ds: [f64; 2]) -> [f64; 2] {
    [-ds[0] / (s * s), -ds[1] / (s * s)]
}

pub fn dominant_wavelength_slopes(xy: Xy, white: Xy, observer: Observer) -> DominantSlopes {
    let locus = spectrum_locus(observer);
    let v = [xy.x - white.x, xy.y - white.y];
    let none = DominantSlopes {
        dominant: [0.0; 2],
        complementary: [0.0; 2],
        purity: [0.0; 2],
    };
    if v[0].hypot(v[1]) < 1e-9 {
        return none;
    }
    if let Some(hit) = locus_ray_hit(&locus, white.x, white.y, v[0], v[1]) {
        let (d_lambda, ds) = hit_slopes(&locus, white, v, &hit);
        return DominantSlopes {
            dominant: d_lambda,
            purity: purity_slope(hit.s, ds),
            ..none
        };
    }
    let back = [-v[0], -v[1]];
    let Some(hit) = locus_ray_hit(&locus, white.x, white.y, back[0], back[1]) else {
        return none;
    };
    // The complementary ray runs along -v, so its slope in v changes sign.
    let (d_lambda, _) = hit_slopes(&locus, white, back, &hit);
    // The slope of a purple's purity, measured to the purple line along v.
    let ends = [locus[0], locus[locus.len() - 1]];
    let purity = locus_ray_hit(&ends, white.x, white.y, v[0], v[1]).map_or([0.0; 2], |purple| {
        purity_slope(purple.s, hit_slopes(&ends, white, v, &purple).1)
    });
    DominantSlopes {
        complementary: [-d_lambda[0], -d_lambda[1]],
        purity,
        ..none
    }
}
/// The tristimulus values of a Planckian radiator at `kelvin`, summed over the observer's
/// 5 nm table and not normalised. Their chromaticities, T from low to high, are the
/// Planckian locus.
pub fn planckian_xyz(kelvin: f64, observer: Observer) -> Xyz {
    let (mut x, mut y, mut z) = (0.0, 0.0, 0.0);
    for &[lambda_nm, xb, yb, zb] in cmf_table(observer) {
        let p = planck(lambda_nm, kelvin);
        x += p * xb;
        y += p * yb;
        z += p * zb;
    }
    Xyz { x, y, z }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spaces::chromaticity_xy;

    #[test]
    fn the_locus_is_the_horseshoe_of_the_2_degree_observer() {
        let locus = spectrum_locus(Observer::Two);
        assert_eq!(locus.len(), 81);
        let at = |nm: f64| *locus.iter().find(|p| p.lambda_nm == nm).unwrap();
        // CIE 1931: 700 nm is at about (0.7347, 0.2653); 520 nm is at about (0.0743, 0.8338)
        // and 460 nm is at about (0.1440, 0.0297).
        assert!((at(700.0).x - 0.7347).abs() < 1e-3 && (at(700.0).y - 0.2653).abs() < 1e-3);
        assert!((at(520.0).x - 0.0743).abs() < 2e-3 && (at(520.0).y - 0.8338).abs() < 2e-3);
        assert!((at(460.0).x - 0.1440).abs() < 2e-3 && (at(460.0).y - 0.0297).abs() < 2e-3);
    }

    #[test]
    fn a_stimulus_on_the_locus_has_its_wavelength_and_full_purity() {
        let locus = spectrum_locus(Observer::Two);
        let white = Xy {
            x: 1.0 / 3.0,
            y: 1.0 / 3.0,
        };
        let p = locus.iter().find(|p| p.lambda_nm == 580.0).unwrap();
        // A point on the segment between two table points, a third of the way to the white.
        let sample = Xy {
            x: white.x + (p.x - white.x) / 3.0,
            y: white.y + (p.y - white.y) / 3.0,
        };
        let d = dominant_wavelength(sample, white, Observer::Two);
        assert!((d.dominant_nm.unwrap() - 580.0).abs() < 1e-6);
        assert!((d.purity - 1.0 / 3.0).abs() < 1e-9);
        assert_eq!(d.complementary_nm, None);
    }

    #[test]
    fn a_purple_has_a_complementary_wavelength_and_no_dominant_one() {
        let white = Xy {
            x: 0.3127,
            y: 0.3290,
        };
        // Between the two ends of the locus, near the purple line.
        let sample = Xy { x: 0.38, y: 0.17 };
        let d = dominant_wavelength(sample, white, Observer::Two);
        assert_eq!(d.dominant_nm, None);
        let complementary = d.complementary_nm.expect("a complementary wavelength");
        assert!((490.0..570.0).contains(&complementary), "{complementary}");
        assert!(d.purity > 0.0 && d.purity < 1.0);
    }

    #[test]
    fn the_white_itself_has_no_dominant_wavelength() {
        let white = Xy {
            x: 0.3127,
            y: 0.3290,
        };
        let d = dominant_wavelength(white, white, Observer::Two);
        assert_eq!(
            (d.dominant_nm, d.complementary_nm, d.purity),
            (None, None, 0.0)
        );
    }

    #[test]
    fn the_planckian_locus_runs_from_red_to_blue_with_temperature() {
        let cool = chromaticity_xy(planckian_xyz(2000.0, Observer::Two));
        let warm = chromaticity_xy(planckian_xyz(6500.0, Observer::Two));
        assert!(cool.x > warm.x && cool.y < warm.y + 0.1);
        // The blackbody at 6500 K is near D65, at about (0.3135, 0.3237).
        assert!(
            (warm.x - 0.3135).abs() < 2e-3 && (warm.y - 0.3237).abs() < 2e-3,
            "{warm:?}"
        );
    }

    #[test]
    fn the_slopes_of_the_wavelengths_and_the_purity_are_their_derivatives() {
        let white = Xy {
            x: 0.3127,
            y: 0.3290,
        };
        // A yellow-green, a blue and a purple, each away from a vertex of the locus.
        let samples = [
            Xy { x: 0.43, y: 0.42 },
            Xy { x: 0.19, y: 0.18 },
            Xy { x: 0.38, y: 0.17 },
        ];
        let h = 1e-7;
        for sample in samples {
            let slopes = dominant_wavelength_slopes(sample, white, Observer::Two);
            let at = |dx: f64, dy: f64| {
                dominant_wavelength(
                    Xy {
                        x: sample.x + dx,
                        y: sample.y + dy,
                    },
                    white,
                    Observer::Two,
                )
            };
            for axis in 0..2 {
                let (up, down) = if axis == 0 {
                    (at(h, 0.0), at(-h, 0.0))
                } else {
                    (at(0.0, h), at(0.0, -h))
                };
                let diff = |a: Option<f64>, b: Option<f64>| match (a, b) {
                    (Some(a), Some(b)) => (a - b) / (2.0 * h),
                    _ => 0.0,
                };
                let checks = [
                    (
                        slopes.dominant[axis],
                        diff(up.dominant_nm, down.dominant_nm),
                    ),
                    (
                        slopes.complementary[axis],
                        diff(up.complementary_nm, down.complementary_nm),
                    ),
                    (slopes.purity[axis], (up.purity - down.purity) / (2.0 * h)),
                ];
                for (analytic, numeric) in checks {
                    assert!(
                        (analytic - numeric).abs() <= 1e-5 * numeric.abs().max(1.0),
                        "{sample:?} axis {axis}: {analytic} against {numeric}"
                    );
                }
            }
        }
    }
}
