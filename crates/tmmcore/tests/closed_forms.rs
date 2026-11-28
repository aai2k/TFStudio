//! The kernel against results that need no recorded data: Macleod's closed form
//! for one layer, Fresnel's equations, the energy identity for an absorbing
//! incident medium, and the rules of the call itself.

use num_complex::Complex64;
use std::f64::consts::PI;
use tmmcore::{
    GridLayer, GridStack, Layer, Location, Polarization, Rta, Stack, TmmError, coefficients,
    spectrum,
};

const AIR: Complex64 = Complex64::new(1.0, 0.0);
const GLASS: Complex64 = Complex64::new(1.52, 0.0);

fn n(re: f64) -> Complex64 {
    Complex64::new(re, 0.0)
}

fn layer(index: Complex64, thickness_nm: f64) -> Layer {
    Layer {
        index,
        thickness_nm,
    }
}

fn rta(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    incident: Complex64,
    substrate: Complex64,
    layers: &[Layer],
) -> Rta {
    let stack = Stack {
        incident,
        substrate,
        layers,
    };
    coefficients(wavelength_nm, angle_deg, pol, &stack)
        .unwrap()
        .rta
}

/// Tilted admittance of a lossless medium of index `n` at the angle where
/// `n0 sin(theta0) = n sin(theta)`: `n cos(theta)` for s, `n / cos(theta)` for p.
fn admittance(n0: f64, theta0_deg: f64, n: f64, pol: Polarization) -> f64 {
    let sin0 = (theta0_deg * PI / 180.0).sin();
    let cos = (1.0 - (n0 * sin0 / n).powi(2)).sqrt();
    match pol {
        Polarization::S => n * cos,
        Polarization::P => n / cos,
    }
}

/// Reflectance of one lossless layer of index `n1` and thickness `d` on a
/// substrate of index `nm`, from Macleod, Thin-Film Optical Filters 5th ed.,
/// Eq. 4.5 (Chapter 4, Single Layer), with tilted admittances.
fn macleod_eq_4_5(
    n0: f64,
    n1: f64,
    nm: f64,
    d: f64,
    lambda: f64,
    theta0_deg: f64,
    pol: Polarization,
) -> f64 {
    let e0 = admittance(n0, theta0_deg, n0, pol);
    let e1 = admittance(n0, theta0_deg, n1, pol);
    let em = admittance(n0, theta0_deg, nm, pol);
    let sin0 = (theta0_deg * PI / 180.0).sin();
    let cos1 = (1.0 - (n0 * sin0 / n1).powi(2)).sqrt();
    let delta = 2.0 * PI * n1 * d * cos1 / lambda;
    let (c2, s2) = (delta.cos().powi(2), delta.sin().powi(2));
    let top = (e0 - em).powi(2) * c2 + (e0 * em / e1 - e1).powi(2) * s2;
    let bottom = (e0 + em).powi(2) * c2 + (e0 * em / e1 + e1).powi(2) * s2;
    top / bottom
}

#[test]
fn one_layer_matches_macleod_eq_4_5() {
    let mut worst = 0.0_f64;
    for (n1, d) in [(1.38, 99.6), (2.35, 41.0), (1.7, 230.0), (3.5, 17.0)] {
        for angle in [0.0, 15.0, 45.0, 60.0, 75.0] {
            for pol in [Polarization::S, Polarization::P] {
                for lambda in [400.0, 550.0, 700.0] {
                    let got = rta(lambda, angle, pol, AIR, GLASS, &[layer(n(n1), d)]);
                    let want = macleod_eq_4_5(1.0, n1, 1.52, d, lambda, angle, pol);
                    worst = worst.max((got.reflectance - want).abs());
                    // The layer is lossless, so what is not reflected is transmitted.
                    assert!((got.reflectance + got.transmittance - 1.0).abs() < 1e-14);
                    assert!(got.absorptance < 1e-14);
                }
            }
        }
    }
    // Two correct evaluations of one expression in doubles: round-off only.
    assert!(worst < 1e-14, "worst difference {worst:e}");
}

#[test]
fn quarter_wave_of_the_right_index_reflects_nothing() {
    // Macleod, Chapter 4 (Single Layer): a quarter wave of admittance sqrt(y0 ym)
    // is a perfect single-layer antireflection coating at that wavelength.
    let n1 = 1.52_f64.sqrt();
    let lambda = 550.0;
    let got = rta(
        lambda,
        0.0,
        Polarization::S,
        AIR,
        GLASS,
        &[layer(n(n1), lambda / (4.0 * n1))],
    );
    assert!(got.reflectance < 1e-30, "R = {:e}", got.reflectance);
}

#[test]
fn bare_interface_is_fresnel_up_to_grazing_incidence() {
    // T = 4 eta0 etas / (eta0 + etas)^2 with the exact cosine, so nothing cancels.
    for angle in [0.0, 30.0, 60.0, 89.9, 89.99999, 89.9999999, 90.0] {
        for pol in [Polarization::S, Polarization::P] {
            let got = rta(550.0, angle, pol, AIR, GLASS, &[]);
            let rad = angle * PI / 180.0;
            let cos_s = (1.52_f64.powi(2) - rad.sin().powi(2)).sqrt() / 1.52;
            let (e0, es) = match pol {
                Polarization::S => (rad.cos(), 1.52 * cos_s),
                Polarization::P => (1.0 / rad.cos(), 1.52 / cos_s),
            };
            let t = 4.0 * e0 * es / (e0 + es).powi(2);
            // At 90 degrees e0 is 1/6e-17 for p: T is then 1e-16 and the relative
            // comparison is the one that means something.
            assert!(
                (got.transmittance - t).abs() <= 1e-12 * t,
                "{angle} deg {pol:?}: T = {} against {t}",
                got.transmittance
            );
            assert!((got.reflectance - (1.0 - t)).abs() < 1e-15);
        }
    }
}

#[test]
fn a_layer_of_the_incident_index_changes_nothing_at_grazing_incidence() {
    // An air layer under air is a phase delay and nothing else.
    for angle in [89.9, 89.99999, 89.9999999, 90.0] {
        for pol in [Polarization::S, Polarization::P] {
            let bare = rta(550.0, angle, pol, AIR, GLASS, &[]);
            let with = rta(550.0, angle, pol, AIR, GLASS, &[layer(AIR, 50.0)]);
            assert!((with.transmittance - bare.transmittance).abs() <= 1e-12 * bare.transmittance);
            assert!((with.reflectance - bare.reflectance).abs() < 1e-15);
        }
    }
}

#[test]
fn p_and_s_coincide_at_normal_incidence() {
    // Tilted admittance n / cos(theta) puts r_p = r_s at normal incidence
    // (Macleod 5th ed., Section 9.2), whatever the stack holds.
    let silver = Complex64::new(0.15, 3.2);
    let layers = [
        layer(Complex64::new(2.35, 0.0005), 110.0),
        layer(silver, 20.0),
        layer(n(1.46), 95.0),
    ];
    let stack = Stack {
        incident: AIR,
        substrate: GLASS,
        layers: &layers,
    };
    let s = coefficients(550.0, 0.0, Polarization::S, &stack).unwrap();
    let p = coefficients(550.0, 0.0, Polarization::P, &stack).unwrap();
    assert_eq!(s.reflection, p.reflection);
    assert_eq!(s.rta, p.rta);
}

#[test]
fn layers_of_one_material_add_their_thicknesses() {
    // Matrices of one admittance compose by adding phases.
    let h = Complex64::new(2.35, 0.0005);
    for pol in [Polarization::S, Polarization::P] {
        let split = [layer(h, 40.0), layer(h, 70.0), layer(n(1.46), 95.0)];
        let whole = [layer(h, 110.0), layer(n(1.46), 95.0)];
        let a = rta(550.0, 40.0, pol, AIR, GLASS, &split);
        let b = rta(550.0, 40.0, pol, AIR, GLASS, &whole);
        assert!((a.reflectance - b.reflectance).abs() < 1e-14);
        assert!((a.transmittance - b.transmittance).abs() < 1e-14);
    }
}

#[test]
fn a_layer_with_no_positive_thickness_is_absent() {
    let h = n(2.35);
    let l = n(1.46);
    for angle in [0.0, 40.0] {
        for pol in [Polarization::S, Polarization::P] {
            let plain = rta(
                550.0,
                angle,
                pol,
                AIR,
                GLASS,
                &[layer(h, 110.0), layer(h, 88.0)],
            );
            for bad in [f64::NAN, -25.0, 0.0, f64::NEG_INFINITY] {
                let layers = [layer(h, 110.0), layer(l, bad), layer(h, 88.0)];
                assert_eq!(
                    rta(550.0, angle, pol, AIR, GLASS, &layers),
                    plain,
                    "thickness {bad}"
                );
            }
        }
    }
}

#[test]
fn absorbing_incident_medium_obeys_the_energy_identity() {
    // Over lossless layers the only way R + T departs from 1 is the interference
    // of the incident and reflected waves in the absorbing medium:
    // 1 - R - T = -2 (Im eta0 / Re eta0) Im r, exact at every angle and
    // polarization (tmmcore tests/absorbing_incident.mjs, Macleod Eq. 2.83).
    let (h, l) = (n(2.3), n(1.46));
    let four = [
        layer(h, 110.0),
        layer(l, 95.0),
        layer(h, 60.0),
        layer(l, 130.0),
    ];
    let quarter: Vec<Layer> = (0..21)
        .map(|i| {
            if i % 2 == 1 {
                layer(l, 94.2)
            } else {
                layer(h, 58.5)
            }
        })
        .collect();
    let mut worst = 0.0_f64;
    for layers in [&four[..], &quarter[..]] {
        for k0 in [1e-6, 1e-4, 1e-2] {
            for angle in [0.0, 30.0, 60.0] {
                for pol in [Polarization::S, Polarization::P] {
                    let stack = Stack {
                        incident: Complex64::new(1.5, k0),
                        substrate: GLASS,
                        layers,
                    };
                    let c = coefficients(550.0, angle, pol, &stack).unwrap();
                    let eta0 = c.incident_admittance;
                    let interference = -2.0 * (eta0.im / eta0.re) * c.reflection.im;
                    let gap = 1.0 - c.rta.reflectance - c.rta.transmittance - interference;
                    worst = worst.max(gap.abs());
                    // Lossless layers absorb nothing, whatever the incident medium does.
                    assert!(c.rta.absorptance < 1e-14);
                }
            }
        }
    }
    // tmmcore's own check finds 1.6e-15; the bound there is 1e-14.
    assert!(worst < 1e-14, "worst gap {worst:e}");
}

#[test]
fn bare_interface_into_the_conjugate_index_is_macleod_eq_2_84() {
    // R = k0^2 / n0^2 and T = 1 + k0^2 / n0^2 into the complex conjugate of the
    // incident index.
    for (re, im) in [(1.5, 0.01), (1.5, 0.1), (2.0, 0.3)] {
        let got = rta(
            550.0,
            0.0,
            Polarization::S,
            Complex64::new(re, im),
            Complex64::new(re, -im),
            &[],
        );
        let ratio = (im / re).powi(2);
        assert!(
            (got.reflectance - ratio).abs() < 1e-15,
            "R {} for n0 = {re} + {im}i",
            got.reflectance
        );
        assert!((got.transmittance - (1.0 + ratio)).abs() < 1e-15);
    }
}

#[test]
fn spectrum_is_the_point_call_at_every_wavelength() {
    let wavelengths: Vec<f64> = (0..30).map(|i| 400.0 + 12.5 * i as f64).collect();
    let count = wavelengths.len();
    // An index that varies with wavelength, in every medium and in the layers.
    let index = |a: f64, b: f64, k: f64| -> Vec<Complex64> {
        wavelengths
            .iter()
            .map(|w| Complex64::new(a + b / (w * w), k))
            .collect()
    };
    let grid = GridStack {
        incident: vec![AIR; count],
        substrate: index(1.5, 4.2e3, 0.0),
        layers: vec![
            GridLayer {
                index: index(2.25, 2.4e4, 0.0005),
                thickness_nm: 110.0,
            },
            GridLayer {
                index: index(1.44, 3.6e3, 0.0),
                thickness_nm: f64::NAN,
            },
            GridLayer {
                index: index(0.4, 1e5, 2.5),
                thickness_nm: 18.0,
            },
        ],
    };
    for angles in [
        vec![37.0],
        (0..count).map(|i| 2.0 * i as f64).collect::<Vec<_>>(),
    ] {
        let got = spectrum(&wavelengths, &angles, &grid).unwrap();
        for i in 0..count {
            let layers: Vec<Layer> = grid
                .layers
                .iter()
                .map(|l| layer(l.index[i], l.thickness_nm))
                .collect();
            let stack = Stack {
                incident: grid.incident[i],
                substrate: grid.substrate[i],
                layers: &layers,
            };
            let angle = if angles.len() == 1 {
                angles[0]
            } else {
                angles[i]
            };
            for (pol, side) in [(Polarization::S, &got.s), (Polarization::P, &got.p)] {
                let want = coefficients(wavelengths[i], angle, pol, &stack)
                    .unwrap()
                    .rta;
                assert_eq!(side.reflectance[i], want.reflectance);
                assert_eq!(side.transmittance[i], want.transmittance);
                assert_eq!(side.absorptance[i], want.absorptance);
            }
        }
        let mean = got.average();
        for i in 0..count {
            assert_eq!(
                mean.reflectance[i],
                (got.s.reflectance[i] + got.p.reflectance[i]) / 2.0
            );
        }
    }
}

#[test]
fn inputs_that_cannot_be_evaluated_are_errors() {
    let l = [layer(n(1.46), 100.0)];
    let stack = Stack {
        incident: AIR,
        substrate: GLASS,
        layers: &l,
    };
    let at = |wavelength: f64, angle: f64| coefficients(wavelength, angle, Polarization::S, &stack);
    assert_eq!(at(0.0, 0.0).unwrap_err(), TmmError::InvalidWavelength(0.0));
    assert_eq!(
        at(-550.0, 0.0).unwrap_err(),
        TmmError::InvalidWavelength(-550.0)
    );
    assert!(matches!(at(f64::NAN, 0.0), Err(TmmError::InvalidWavelength(w)) if w.is_nan()));
    assert_eq!(
        at(550.0, f64::INFINITY).unwrap_err(),
        TmmError::InvalidAngle(f64::INFINITY)
    );

    let bad = |incident, substrate, layers: &[Layer]| {
        coefficients(
            550.0,
            0.0,
            Polarization::S,
            &Stack {
                incident,
                substrate,
                layers,
            },
        )
    };
    let nan = Complex64::new(f64::NAN, 0.0);
    assert_eq!(
        bad(nan, GLASS, &l).unwrap_err(),
        TmmError::InvalidIndex(Location::Incident)
    );
    assert_eq!(
        bad(AIR, nan, &l).unwrap_err(),
        TmmError::InvalidIndex(Location::Substrate)
    );
    assert_eq!(
        bad(AIR, GLASS, &[l[0], layer(nan, 10.0)]).unwrap_err(),
        TmmError::InvalidIndex(Location::Layer(1))
    );
    assert_eq!(
        bad(AIR, GLASS, &[layer(n(1.46), f64::INFINITY)]).unwrap_err(),
        TmmError::InvalidThickness(0)
    );
}

#[test]
fn a_grid_of_the_wrong_size_is_an_error() {
    let wavelengths = [500.0, 600.0, 700.0];
    let ok = || GridStack {
        incident: vec![AIR; 3],
        substrate: vec![GLASS; 3],
        layers: vec![GridLayer {
            index: vec![n(1.46); 3],
            thickness_nm: 100.0,
        }],
    };
    assert!(spectrum(&wavelengths, &[0.0], &ok()).is_ok());
    assert!(spectrum(&wavelengths, &[0.0, 10.0, 20.0], &ok()).is_ok());

    let short_angles = spectrum(&wavelengths, &[0.0, 10.0], &ok()).unwrap_err();
    assert_eq!(
        short_angles,
        TmmError::GridLength {
            what: "angles",
            expected: 3,
            found: 2
        }
    );
    let mut g = ok();
    g.substrate.pop();
    assert!(matches!(
        spectrum(&wavelengths, &[0.0], &g),
        Err(TmmError::GridLength {
            what: "substrate index",
            ..
        })
    ));
    let mut g = ok();
    g.layers[0].index.pop();
    assert!(matches!(
        spectrum(&wavelengths, &[0.0], &g),
        Err(TmmError::GridLength {
            what: "layer index",
            ..
        })
    ));
    let mut g = ok();
    g.layers[0].index[1] = Complex64::new(f64::INFINITY, 0.0);
    assert_eq!(
        spectrum(&wavelengths, &[0.0], &g).unwrap_err(),
        TmmError::InvalidIndex(Location::Layer(0))
    );
    assert_eq!(
        spectrum(&[500.0, f64::NAN, 700.0], &[0.0], &ok())
            .map(|_| ())
            .unwrap_err()
            .to_string(),
        "wavelength must be finite and positive, got NaN nm"
    );
}

#[test]
fn an_empty_grid_gives_empty_spectra() {
    let grid = GridStack {
        incident: vec![],
        substrate: vec![],
        layers: vec![],
    };
    let got = spectrum(&[], &[0.0], &grid).unwrap();
    assert!(got.s.reflectance.is_empty() && got.p.absorptance.is_empty());
}
