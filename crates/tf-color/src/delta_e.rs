//! Colour differences in CIELAB: ΔE*ab and CIEDE2000.

use crate::spaces::Lab;

/// The seventh power of 25, the constant of the chroma weighting in CIEDE2000.
const POW25_7: f64 = 6_103_515_625.0;

/// The CIEDE2000 hue angle h' in degrees `[0, 360)`; 0 where both components are 0.
fn hue_prime(b: f64, a_prime: f64) -> f64 {
    if b == 0.0 && a_prime == 0.0 {
        return 0.0;
    }
    let h = b.atan2(a_prime).to_degrees();
    if h < 0.0 { h + 360.0 } else { h }
}

/// The CIEDE2000 hue difference, Sharma, Wu and Dalal 2005, Eq. 10.
fn delta_hue_prime(c1: f64, c2: f64, h1: f64, h2: f64) -> f64 {
    if c1 * c2 == 0.0 {
        return 0.0;
    }
    let d = h2 - h1;
    if d > 180.0 {
        d - 360.0
    } else if d < -180.0 {
        d + 360.0
    } else {
        d
    }
}

/// The CIEDE2000 mean hue, Sharma, Wu and Dalal 2005, Eq. 14.
fn mean_hue_prime(c1: f64, c2: f64, h1: f64, h2: f64) -> f64 {
    if c1 * c2 == 0.0 {
        return h1 + h2;
    }
    if (h1 - h2).abs() <= 180.0 {
        return (h1 + h2) / 2.0;
    }
    (h1 + h2 + if h1 + h2 < 360.0 { 360.0 } else { -360.0 }) / 2.0
}

/// The CIEDE2000 colour difference with `kL = kC = kH = 1`: Sharma, Wu and Dalal,
/// Color Res. Appl. 30, 21 (2005), Eqs. 2 to 24.
pub fn ciede2000(first: &Lab, second: &Lab) -> f64 {
    let c1 = first.a.hypot(first.b);
    let c2 = second.a.hypot(second.b);
    let c_bar7 = ((c1 + c2) / 2.0).powi(7);
    let g = 0.5 * (1.0 - (c_bar7 / (c_bar7 + POW25_7)).sqrt());
    let (a1p, a2p) = ((1.0 + g) * first.a, (1.0 + g) * second.a);
    let (c1p, c2p) = (a1p.hypot(first.b), a2p.hypot(second.b));
    let (h1p, h2p) = (hue_prime(first.b, a1p), hue_prime(second.b, a2p));
    let delta_l = second.l - first.l;
    let delta_c = c2p - c1p;
    let delta_h = delta_hue_prime(c1p, c2p, h1p, h2p);
    let big_delta_h = 2.0 * (c1p * c2p).sqrt() * (delta_h.to_radians() / 2.0).sin();
    let l_bar = (first.l + second.l) / 2.0;
    let c_bar = (c1p + c2p) / 2.0;
    let h_bar = mean_hue_prime(c1p, c2p, h1p, h2p);
    let t = 1.0 - 0.17 * (h_bar - 30.0).to_radians().cos()
        + 0.24 * (2.0 * h_bar).to_radians().cos()
        + 0.32 * (3.0 * h_bar + 6.0).to_radians().cos()
        - 0.20 * (4.0 * h_bar - 63.0).to_radians().cos();
    let delta_theta = 30.0 * (-((h_bar - 275.0) / 25.0).powi(2)).exp();
    let c_bar_p7 = c_bar.powi(7);
    let r_c = 2.0 * (c_bar_p7 / (c_bar_p7 + POW25_7)).sqrt();
    let s_l = 1.0 + 0.015 * (l_bar - 50.0).powi(2) / (20.0 + (l_bar - 50.0).powi(2)).sqrt();
    let s_c = 1.0 + 0.045 * c_bar;
    let s_h = 1.0 + 0.015 * c_bar * t;
    let r_t = -(2.0 * delta_theta).to_radians().sin() * r_c;
    let (lightness, chroma, hue) = (delta_l / s_l, delta_c / s_c, big_delta_h / s_h);
    (lightness * lightness + chroma * chroma + hue * hue + r_t * chroma * hue).sqrt()
}

/// How a colour differs from a reference, both CIE L*a*b*.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LabDifference {
    /// ΔL*, Δa* and Δb*, each the colour less the reference.
    pub d_l: f64,
    pub d_a: f64,
    pub d_b: f64,
    /// ΔE*ab, the straight-line distance in CIELAB, which that space is built to make
    /// proportional to the difference seen (Macleod section 12.2).
    pub d_e_ab: f64,
    /// ΔE00, CIEDE2000.
    pub d_e_00: f64,
}

/// How `lab` differs from `reference`.
pub fn lab_difference(reference: &Lab, lab: &Lab) -> LabDifference {
    let d_l = lab.l - reference.l;
    let d_a = lab.a - reference.a;
    let d_b = lab.b - reference.b;
    LabDifference {
        d_l,
        d_a,
        d_b,
        d_e_ab: (d_l * d_l + d_a * d_a + d_b * d_b).sqrt(),
        d_e_00: ciede2000(reference, lab),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identical_colours_have_no_difference() {
        let c = Lab::new(50.0, 20.0, -30.0);
        let d = lab_difference(&c, &c);
        assert_eq!(
            (d.d_l, d.d_a, d.d_b, d.d_e_ab, d.d_e_00),
            (0.0, 0.0, 0.0, 0.0, 0.0)
        );
    }

    #[test]
    fn the_difference_is_symmetric_and_e_ab_is_the_euclidean_distance() {
        let (p, q) = (Lab::new(40.0, 10.0, 5.0), Lab::new(43.0, 6.0, 5.0));
        assert!((ciede2000(&p, &q) - ciede2000(&q, &p)).abs() < 1e-12);
        assert!((lab_difference(&p, &q).d_e_ab - 5.0).abs() < 1e-12);
    }

    #[test]
    fn pair_1_of_sharma_wu_and_dalal_is_2_0425() {
        // Table 1 of the paper: ΔE00 = 2.0425.
        let d = ciede2000(
            &Lab::new(50.0, 2.6772, -79.7751),
            &Lab::new(50.0, 0.0, -82.7485),
        );
        assert!((d - 2.0425).abs() < 5e-5, "{d}");
    }
}
