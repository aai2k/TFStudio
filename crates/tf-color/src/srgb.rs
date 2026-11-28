//! XYZ to an sRGB swatch, with Bradford chromatic adaptation.

use crate::spaces::Xyz;

/// The Bradford chromatic-adaptation matrix (a von Kries scaling in its cone space).
const M_BFD: [[f64; 3]; 3] = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
];
const M_BFD_INV: [[f64; 3]; 3] = [
    [0.9869929, -0.1470543, 0.1599627],
    [0.4323053, 0.5183603, 0.0492912],
    [-0.0085287, 0.0400428, 0.9684867],
];
/// XYZ to linear sRGB, D65 (IEC 61966-2-1).
const M_XYZ_RGB: [[f64; 3]; 3] = [
    [3.2406255, -1.5372080, -0.4986286],
    [-0.9689307, 1.8757561, 0.0415175],
    [0.0557101, -0.2040211, 1.0569959],
];

/// The D65 white the sRGB matrix is defined on, with Y 1.
const D65_WHITE: [f64; 3] = [0.95047, 1.0, 1.08883];

fn mul3(m: &[[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    [
        m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
        m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
        m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    ]
}

/// `xyz` seen under the white `from` as the XYZ that looks the same under the white
/// `to`: Bradford. Both whites are on the scale of `xyz`.
fn bradford(xyz: [f64; 3], from: [f64; 3], to: [f64; 3]) -> [f64; 3] {
    let source = mul3(&M_BFD, from);
    let destination = mul3(&M_BFD, to);
    let lms = mul3(&M_BFD, xyz);
    mul3(
        &M_BFD_INV,
        [
            lms[0] * destination[0] / source[0],
            lms[1] * destination[1] / source[1],
            lms[2] * destination[2] / source[2],
        ],
    )
}

/// The sRGB transfer curve, linear 0..1 to encoded 0..1 (IEC 61966-2-1).
fn encode(v: f64) -> f64 {
    if v <= 0.0031308 {
        12.92 * v
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

/// The sRGB swatch of the sample, Bradford-adapted from the source illuminant's white to
/// D65 so the patch shows the perceived colour under that source; channels 0 to 255,
/// clipped to the gamut.
///
/// Without `fit` the swatch is scaled against a perfect (100 percent) white reflector, so
/// a near-zero luminance renders as black: faithful, but it hides the hue. A strong
/// antireflection coating has a saturated but extremely dim reflected colour, and against
/// a bright source the eye still reads that hue. With `fit` the sample's linear RGB is
/// normalised to its peak channel, showing the hue at full brightness whatever the
/// luminance.
pub fn xyz_to_srgb(xyz: Xyz, white: Xyz, fit: bool) -> [u8; 3] {
    let source = [xyz.x / 100.0, xyz.y / 100.0, xyz.z / 100.0];
    let white = [white.x / 100.0, white.y / 100.0, white.z / 100.0];
    let mut rgb = mul3(&M_XYZ_RGB, bradford(source, white, D65_WHITE));
    if fit {
        let peak = rgb[0].max(rgb[1]).max(rgb[2]).max(1e-12);
        rgb = rgb.map(|v| v.max(0.0) / peak);
    }
    rgb.map(|v| (encode(v.clamp(0.0, 1.0)) * 255.0).round() as u8)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WHITE: Xyz = Xyz {
        x: 95.047,
        y: 100.0,
        z: 108.883,
    };

    #[test]
    fn the_white_is_white_and_the_black_is_black() {
        assert_eq!(xyz_to_srgb(WHITE, WHITE, false), [255, 255, 255]);
        assert_eq!(
            xyz_to_srgb(
                Xyz {
                    x: 0.0,
                    y: 0.0,
                    z: 0.0
                },
                WHITE,
                false
            ),
            [0, 0, 0]
        );
        // A white of another illuminant is still white once adapted.
        let d50 = Xyz {
            x: 96.422,
            y: 100.0,
            z: 82.521,
        };
        assert_eq!(xyz_to_srgb(d50, d50, false), [255, 255, 255]);
    }

    #[test]
    fn grey_is_grey_with_the_transfer_curve() {
        // Linear 0.18 encodes to 0.4614, 118 of 255 (IEC 61966-2-1).
        let grey = Xyz {
            x: 17.109,
            y: 18.0,
            z: 19.599,
        };
        let [r, g, b] = xyz_to_srgb(grey, WHITE, false);
        assert!(
            r.abs_diff(118) <= 1 && g.abs_diff(118) <= 1 && b.abs_diff(118) <= 1,
            "{r} {g} {b}"
        );
    }

    #[test]
    fn fitting_shows_a_dim_colour_at_full_brightness() {
        let dim = Xyz {
            x: 0.002,
            y: 0.001,
            z: 0.0005,
        };
        assert_eq!(xyz_to_srgb(dim, WHITE, false), [0, 0, 0]);
        let fitted = xyz_to_srgb(dim, WHITE, true);
        assert_eq!(fitted.iter().copied().max(), Some(255));
    }

    #[test]
    fn a_colour_outside_the_gamut_is_clipped_to_it() {
        // A very saturated green outside sRGB: the red channel would go negative.
        let green = Xyz {
            x: 10.0,
            y: 60.0,
            z: 5.0,
        };
        let [r, g, b] = xyz_to_srgb(green, WHITE, false);
        assert_eq!(r, 0);
        assert!(g > 200 && b < 100, "{g} {b}");
    }
}
