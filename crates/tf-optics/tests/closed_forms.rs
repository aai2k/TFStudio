//! `spectrum` against results that follow from the characteristic matrix and the
//! incoherent sum in closed form, with no reference to the JavaScript app: Fresnel's
//! formulas for one interface, the quarter-wave coating, the transparent and the
//! absorbing plate, and the symmetry between the front and the back of a part.

use serde_json::json;
use std::f64::consts::PI;
use tf_design::Design;
use tf_optics::{EvalMode, spectrum};

/// A design of constant-index materials: glass of 1.52 (`user:Glass`), a low-index
/// film of 1.38 (`user:Low`) and a glass with a small constant extinction
/// (`user:Dark`, k = 1e-6), in air.
fn design(
    substrate: &str,
    thickness_mm: f64,
    front: &[(&str, f64)],
    back: &[(&str, f64)],
) -> Design {
    let layers = |list: &[(&str, f64)]| -> Vec<_> {
        list.iter()
            .map(|(m, d)| json!({ "material": m, "thickness": d }))
            .collect()
    };
    let constant = |n: f64, k: f64| {
        json!({ "formulaNum": 102, "coefficients": [n], "interp": "linear",
                "kTable": [{ "lam_um": 0.1, "k": k }, { "lam_um": 20.0, "k": k }] })
    };
    let file = json!({
        "incidentMedium": "Air", "exitMedium": "Air",
        "substrate": { "material": substrate, "thickness": thickness_mm },
        "frontLayers": layers(front), "backLayers": layers(back),
        "materials": {
            "user:Glass": constant(1.52, 0.0),
            "user:Low": constant(1.38, 0.0),
            "user:High": constant(2.1, 0.0),
            "user:Dark": constant(1.52, 1e-6),
            "user:Incident": constant(1.5, 0.1),
            "user:Film": constant(2.0, 0.0),
            "user:Slab": constant(1.2, 0.5),
            "user:DenseIncident": constant(1.65, 0.08),
            "user:DenseFilm": constant(2.1, 0.02),
            "user:LowSlab": constant(1.2, 0.35),
            "user:Exit": constant(1.55, 0.03),
        },
    });
    Design::from_json(&file.to_string()).unwrap()
}

fn at(design: &Design, lambda: f64, angle: f64, mode: EvalMode) -> tf_optics::Spectrum {
    spectrum(design, &[lambda], angle, mode).unwrap()
}

#[test]
fn an_absorbing_incident_medium_cannot_heat_a_lossless_part() {
    let mut part = design("Air", 1.0, &[("user:Film", 100.0)], &[]);
    part.incident_medium = Some("user:Incident".into());
    let whole = at(&part, 550.0, 0.0, EvalMode::Total);
    for side in [&whole.s, &whole.p] {
        assert!((side.reflectance[0] - 0.11978014276305407).abs() < 1e-14);
        assert!((side.transmittance[0] - 0.8424387486472146).abs() < 1e-14);
        assert!(
            side.absorptance[0].abs() < 1e-14,
            "A = {}",
            side.absorptance[0]
        );
    }
}

#[test]
fn oblique_absorbing_slab_matches_byrnes_incoherent_solution() {
    // inc_tmm and inc_absorp_in_each_layer, tmm 0.2.0, air | 150 nm | air.
    let part = design("user:Slab", 0.00015, &[], &[]);
    let whole = at(&part, 550.0, 78.0, EvalMode::Total);
    for (side, r, t, a) in [
        (
            &whole.s,
            0.5636130132774261,
            0.02898504175410569,
            0.40740194496846865,
        ),
        (
            &whole.p,
            0.27150084678507136,
            0.048316443524344756,
            0.6801827096905838,
        ),
    ] {
        assert!(
            (side.transmittance[0] - t).abs() < 1e-14,
            "T = {}",
            side.transmittance[0]
        );
        assert!((side.reflectance[0] - r).abs() < 1e-14);
        assert!((side.absorptance[0] - a).abs() < 1e-14);
    }
}

#[test]
fn returning_light_from_a_lossless_plate_does_not_count_as_absorption() {
    // Independent inc_tmm solution, with repeated round trips in the glass.
    let mut part = design("user:Glass", 1.0, &[("user:Film", 100.0)], &[]);
    part.incident_medium = Some("user:Incident".into());
    let whole = at(&part, 550.0, 27.0, EvalMode::Total);
    for (side, r, t) in [
        (&whole.s, 0.13924675291991412, 0.8440086562160497),
        (&whole.p, 0.04257497737991762, 0.9499660483275456),
    ] {
        assert!((side.reflectance[0] - r).abs() < 2e-13);
        assert!((side.transmittance[0] - t).abs() < 2e-13);
        assert!(side.absorptance[0].abs() < 2e-13);
    }
}

fn coated_lossy_plate() -> Design {
    let mut part = design(
        "user:LowSlab",
        0.00023,
        &[("user:DenseFilm", 100.0)],
        &[("user:Low", 77.0)],
    );
    part.incident_medium = Some("user:DenseIncident".into());
    part.exit_medium = Some("user:Exit".into());
    part
}

#[test]
fn first_plate_paths_match_byrnes_with_different_coatings_and_absorbing_media() {
    // tmm 0.2.0 coh_tmm on the forward, reversed front and rear stacks with
    // the same real transverse index. The glass crosses 230 nm per axial pass.
    let rows = tf_optics::first_plate_paths(&coated_lossy_plate(), &[550.0], &[0.0, 58.0]).unwrap();
    for (row, rear, direct, round_trip) in [
        (
            &rows[0],
            [0.00023594385360299104; 2],
            [0.13933586250189486; 2],
            [2.1655629048539246e-5; 2],
        ),
        (
            &rows[1],
            [7.096468673344448e-6, 1.1424326214023043e-5],
            [0.005498648285587718, 0.005072975466413597],
            [3.882411705899163e-6, 1.9081017949081933e-6],
        ),
    ] {
        for pol in 0..2 {
            assert!((row.rear_return[pol][0] - rear[pol]).abs() < 1e-14);
            assert!((row.direct_transmission[pol][0] - direct[pol]).abs() < 1e-14);
            assert!((row.round_trip[pol][0] - round_trip[pol]).abs() < 1e-16);
        }
    }
}

#[test]
fn the_first_pulse_uses_one_transit_and_the_same_transverse_wavevector() {
    use tf_optics::pulse::{Channel, ResponseOptions, ResponsePolarization, coating_responses};
    use tf_optics::{Coefficient, PhaseSide};
    // coh_tmm for each face times exp(-2 Im(kz) d), without the later reflected pulses.
    let part = coated_lossy_plate();
    for (polarization, expected) in [
        (ResponsePolarization::S, 0.005498648285587713),
        (ResponsePolarization::P, 0.005072975466413607),
    ] {
        let options = ResponseOptions {
            side: PhaseSide::Whole,
            target: Coefficient::Transmission,
            polarization,
            theta_deg: 58.0,
        };
        let response = coating_responses(&part, options).unwrap()[0].at(550.0);
        assert!(response.valid, "{:?}", response.reason);
        let first = response.re * response.re + response.im * response.im;
        assert!((first - expected).abs() < 2e-13, "{first} vs {expected}");
    }
}

#[test]
fn a_lossy_substrate_carries_power_above_its_nominal_critical_angle() {
    // tmm 0.2.0 inc_tmm; the angles are chosen so n0 sin(theta0) is real.
    // Sum inc_absorp_in_each_layer over the two coatings and the finite slab.
    let part = coated_lossy_plate();
    let whole = at(&part, 550.0, 58.0, EvalMode::Total);
    for (side, r, t, a) in [
        (
            &whole.s,
            0.6076299428304497,
            0.005498669633687073,
            0.4945642995769075,
        ),
        (
            &whole.p,
            0.16773097465649767,
            0.005072985146185663,
            0.8820386743624574,
        ),
    ] {
        for (got, expected) in [
            (side.reflectance[0], r),
            (side.transmittance[0], t),
            (side.absorptance[0], a),
        ] {
            assert!((got - expected).abs() < 2e-13, "{got} vs {expected}");
        }
    }
}

#[test]
fn a_lossless_plate_has_no_propagating_return_past_cutoff() {
    let mut part = design("Air", 1.0, &[], &[]);
    part.incident_medium = Some("user:Glass".into());
    part.exit_medium = Some("user:Glass".into());
    let whole = at(&part, 550.0, 60.0, EvalMode::Total);
    for side in [&whole.s, &whole.p] {
        assert!((side.reflectance[0] - 1.0).abs() < 1e-14);
        assert!(side.transmittance[0].abs() < 1e-14);
        assert!(side.absorptance[0].abs() < 1e-14);
    }
}

#[test]
fn an_interface_reflects_as_fresnel_says() {
    let d = design("user:Glass", 1.0, &[], &[]);
    let n = 1.52_f64;
    let front = at(&d, 550.0, 0.0, EvalMode::Front);
    let r0 = ((n - 1.0) / (n + 1.0)).powi(2);
    for side in [&front.s, &front.p] {
        assert!((side.reflectance[0] - r0).abs() < 1e-15);
        assert!((side.transmittance[0] - (1.0 - r0)).abs() < 1e-15);
        assert!(side.absorptance[0].abs() < 1e-15);
    }

    // Oblique: r_s = (cos0 - n cos_t) / (cos0 + n cos_t), r_p with the tilted admittance
    // n / cos_t (Macleod 5th ed., Section 9.2): (n cos0 - cos_t) / (n cos0 + cos_t).
    let theta = 55.0_f64.to_radians();
    let cos_t = (1.0 - (theta.sin() / n).powi(2)).sqrt();
    let rs = ((theta.cos() - n * cos_t) / (theta.cos() + n * cos_t)).powi(2);
    let rp = ((n * theta.cos() - cos_t) / (n * theta.cos() + cos_t)).powi(2);
    let oblique = at(&d, 550.0, 55.0, EvalMode::Front);
    assert!((oblique.s.reflectance[0] - rs).abs() < 1e-14);
    assert!((oblique.p.reflectance[0] - rp).abs() < 1e-14);
    assert!(rp < rs);
    // Natural light is the mean of the two.
    assert!((oblique.average().reflectance[0] - (rs + rp) / 2.0).abs() < 1e-14);
}

#[test]
fn bare_builtin_aluminum_matches_the_published_reflectance() {
    let part = design("builtin:Al", 1.0, &[], &[]);
    // Rakić (1995), Table 2, doi:10.1364/AO.34.004755, at 2.2 eV.
    let result = at(&part, 563.57, 0.0, EvalMode::Front);
    for side in [&result.s, &result.p] {
        assert!((side.reflectance[0] - 0.91472).abs() < 5e-6);
    }
}

#[test]
fn a_quarter_wave_film_reflects_by_its_admittance() {
    // At a quarter wave the characteristic matrix (Macleod 5th ed., Eq. 2.111) takes
    // the substrate's admittance ns to n1^2 / ns, and the reflectance follows from the
    // admittance of the assembly: R = ((n0 - Y) / (n0 + Y))^2.
    let (n0, n1, ns) = (1.0_f64, 1.38_f64, 1.52_f64);
    let lambda = 550.0;
    let d = design("user:Glass", 1.0, &[("user:Low", lambda / (4.0 * n1))], &[]);
    let y = n1 * n1 / ns;
    let r = ((n0 - y) / (n0 + y)).powi(2);
    let got = at(&d, lambda, 0.0, EvalMode::Front);
    assert!(
        (got.s.reflectance[0] - r).abs() < 1e-15,
        "{} {r}",
        got.s.reflectance[0]
    );
    assert!(r < 0.0127, "better than the bare glass's 0.0426");
}

#[test]
fn a_transparent_plate_sums_the_incoherent_series() {
    // Equal faces of R = 0.0426: T = (1 - R) / (1 + R) (Macleod 5th ed., Eq. 2.165
    // with R_a = R_b), and with nothing absorbed R_plate = 1 - T = 2 R / (1 + R).
    let d = design("user:Glass", 1.0, &[], &[]);
    let r = ((1.52_f64 - 1.0) / (1.52 + 1.0)).powi(2);
    let got = at(&d, 550.0, 0.0, EvalMode::Total);
    for side in [&got.s, &got.p] {
        assert!((side.transmittance[0] - (1.0 - r) / (1.0 + r)).abs() < 1e-15);
        assert!((side.reflectance[0] - 2.0 * r / (1.0 + r)).abs() < 1e-15);
        assert!(side.absorptance[0].abs() < 1e-15);
    }
}

#[test]
fn an_absorbing_plate_loses_light_in_its_bulk_on_both_passes() {
    // k = 1e-6 in 2 mm at 500 nm, normal incidence: one pass keeps
    // P = exp(-4 pi k d / lambda). Equal faces of reflectance R:
    //   T = (1 - R)^2 P / (1 - R^2 P^2),   R_plate = R + (1 - R)^2 R P^2 / (1 - R^2 P^2).
    let (k, thickness_mm, lambda) = (1e-6, 2.0, 500.0);
    let d = design("user:Dark", thickness_mm, &[], &[]);
    let r = ((1.52_f64 - 1.0) / (1.52 + 1.0)).powi(2);
    let p = (-4.0 * PI * k * thickness_mm * 1e6 / lambda).exp();
    let denominator = 1.0 - r * r * p * p;
    let t = (1.0 - r).powi(2) * p / denominator;
    let reflected = r + (1.0 - r).powi(2) * r * p * p / denominator;
    let got = at(&d, lambda, 0.0, EvalMode::Total);
    // The faces of the plate are in a medium with k = 1e-6, which moves their R and T by
    // terms of order k^2 = 1e-12 that the closed form leaves out; a wrong P, from a
    // thickness in the wrong unit or a missed pass, would move the result by 1e-3.
    let tolerance = 1e-11;
    assert!(
        (got.s.transmittance[0] - t).abs() < tolerance,
        "{} {t}",
        got.s.transmittance[0]
    );
    assert!((got.s.reflectance[0] - reflected).abs() < tolerance);
    assert!((got.s.absorptance[0] - (1.0 - t - reflected)).abs() < tolerance);
    assert!(got.s.absorptance[0] > 0.02, "the bulk takes something");
}

#[test]
fn the_back_coating_seen_from_the_exit_is_the_same_coating_on_the_front() {
    // Air, then 80 nm of the high index, then 95 nm of the low, then glass, whichever
    // face the light comes from. Back layers are listed from the substrate, so the
    // same coating on the back reads high (next to the substrate) after low.
    let front = design(
        "user:Glass",
        1.0,
        &[("user:High", 80.0), ("user:Low", 95.0)],
        &[],
    );
    let back = design(
        "user:Glass",
        1.0,
        &[],
        &[("user:Low", 95.0), ("user:High", 80.0)],
    );
    for angle in [0.0, 40.0] {
        let a = at(&front, 600.0, angle, EvalMode::Front);
        let b = at(&back, 600.0, angle, EvalMode::Back);
        assert_eq!(a, b, "{angle} deg");
    }
}

#[test]
fn a_part_of_lossless_materials_loses_no_light_at_any_angle() {
    let d = design(
        "user:Glass",
        3.0,
        &[
            ("user:High", 60.0),
            ("user:Low", 110.0),
            ("user:High", 45.0),
        ],
        &[("user:Low", 100.0), ("user:High", 70.0)],
    );
    for angle in [0.0, 30.0, 60.0, 80.0] {
        let got = spectrum(&d, &[450.0, 550.0, 700.0], angle, EvalMode::Total).unwrap();
        for side in [&got.s, &got.p] {
            for i in 0..3 {
                let sum = side.reflectance[i] + side.transmittance[i] + side.absorptance[i];
                assert!((sum - 1.0).abs() < 1e-14, "{angle} deg: {sum}");
                assert!(
                    side.absorptance[i] < 1e-12,
                    "{angle} deg: A {}",
                    side.absorptance[i]
                );
            }
        }
    }
}

#[test]
fn layers_of_no_thickness_are_not_in_the_stack() {
    let with = design(
        "user:Glass",
        1.0,
        &[("user:High", 80.0), ("user:Low", 0.0)],
        &[],
    );
    let without = design("user:Glass", 1.0, &[("user:High", 80.0)], &[]);
    for mode in [EvalMode::Front, EvalMode::Total] {
        assert_eq!(
            at(&with, 500.0, 20.0, mode),
            at(&without, 500.0, 20.0, mode)
        );
    }
}

#[test]
fn a_material_with_no_index_at_a_wavelength_is_an_error_not_a_guess() {
    // n^2 = 1 + 4 L^2 / (L^2 - 1) with L in um: negative between 0.5 um and the pole
    // at 1 um, so no real index at 500 nm, and a real one at 2000 nm.
    let file = json!({
        "substrate": { "material": "user:Odd", "thickness": 1 },
        "materials": { "user:Odd": { "formulaNum": 2, "coefficients": [4.0, 1.0] } },
    });
    let d = Design::from_json(&file.to_string()).unwrap();
    assert!(spectrum(&d, &[500.0], 0.0, EvalMode::Front).is_err());
    assert!(spectrum(&d, &[2000.0], 0.0, EvalMode::Front).is_ok());
}

#[test]
fn a_bad_wavelength_or_angle_is_refused() {
    let d = design("user:Glass", 1.0, &[], &[]);
    assert!(spectrum(&d, &[0.0], 0.0, EvalMode::Front).is_err());
    assert!(spectrum(&d, &[550.0], f64::NAN, EvalMode::Front).is_err());
    assert!(
        spectrum(&d, &[], 0.0, EvalMode::Total)
            .unwrap()
            .s
            .reflectance
            .is_empty()
    );
}
