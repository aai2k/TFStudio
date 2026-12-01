//! The phase of a design against things that do not come from the JavaScript app.
//!
//! - `|c|^2` of the reflection of each fixture design is R, which the spectrum code
//!   computes with `tmmcore`'s power kernel and no jets: the phase evaluation reads
//!   the same materials as jets, in the same order, on the right side.
//! - A bare plate transmits with the group delay of its glass, `n_g d / c` with
//!   `n_g = n - lambda dn/dlambda` the group index, where the surfaces have no phase
//!   of their own.
//! - The delays of a design of formula materials against differences of its phase
//!   in angular frequency, with the indices read from the materials and no jets:
//!   GD = -dphi/dw and GDD = -d2phi/dw2 (Macleod 5th ed., Eq. 11.17, as the
//!   JavaScript app cites it).
//! - A material that does not resolve, and the points that have no value.

mod common;

use common::{Worst, data, design_file, relative};
use serde::Deserialize;
use std::f64::consts::PI;
use tf_design::Design;
use tf_optics::{
    Coefficient, EvalMode, OpticsError, PhaseEvaluator, PhaseSide, PolarizationChoice,
    delay_spectrum, spectrum,
};
use tmmcore::C_NM_PER_FS;

fn design(json: &str) -> Design {
    Design::from_json(json).expect("a design")
}

/// BK7, 1 mm, in air, with a coating of three formula materials on the front.
const COATED: &str = r#"{
  "name": "formula stack", "incidentMedium": "builtin:Air", "exitMedium": "builtin:Air",
  "substrate": {"material": "builtin:BK7", "thickness": 1},
  "frontLayers": [
    {"id": "a", "material": "builtin:Al2O3", "thickness": 85},
    {"id": "b", "material": "builtin:SiO2", "thickness": 140},
    {"id": "c", "material": "builtin:MgF2", "thickness": 95}
  ],
  "backLayers": [
    {"id": "d", "material": "builtin:SiO2", "thickness": 120},
    {"id": "e", "material": "builtin:Al2O3", "thickness": 70}
  ],
  "referenceWavelength": 550
}"#;

const PLATE: &str = r#"{
  "name": "plate", "incidentMedium": "builtin:Air", "exitMedium": "builtin:Air",
  "substrate": {"material": "builtin:SiO2", "thickness": 2},
  "frontLayers": [], "backLayers": []
}"#;

#[derive(Deserialize)]
struct Spectra {
    designs: Vec<Fixture>,
}

#[derive(Deserialize)]
struct Fixture {
    file: String,
    blocked: Option<Vec<String>>,
    error: Option<String>,
    grid: Grid,
}

#[derive(Deserialize)]
struct Grid {
    from: f64,
    to: f64,
}

#[test]
fn the_reflection_phase_evaluation_has_the_reflectance_of_the_spectrum() {
    let fixtures: Spectra = data("spectra.json");
    let mut worst = Worst::new("|r|^2 against R", 1e-12);
    let mut compared = 0;
    for fixture in fixtures
        .designs
        .iter()
        .filter(|f| f.blocked.is_none() && f.error.is_none())
    {
        let design = Design::read(&design_file(&fixture.file)).unwrap();
        for (side, mode) in [
            (PhaseSide::Front, EvalMode::Front),
            (PhaseSide::Back, EvalMode::Back),
        ] {
            let Ok(evaluator) = PhaseEvaluator::new(&design, side, Coefficient::Reflection, 20.0)
            else {
                continue;
            };
            let lambdas: Vec<f64> = (0..6)
                .map(|i| {
                    fixture.grid.from
                        + (i as f64 + 0.37) / 6.0 * (fixture.grid.to - fixture.grid.from)
                })
                .collect();
            let reference = match spectrum(&design, &lambdas, 20.0, mode) {
                Ok(s) => s,
                Err(OpticsError::Design(_)) => continue,
                Err(other) => panic!("{}: {other}", fixture.file),
            };
            for (pol, curve) in [
                (PolarizationChoice::S, &reference.s.reflectance),
                (PolarizationChoice::P, &reference.p.reflectance),
            ] {
                for (&lambda, &r) in lambdas.iter().zip(curve) {
                    let point = evaluator.evaluate(lambda, pol);
                    let Ok(values) = point.values else { continue };
                    compared += 1;
                    // |r|^2 is R for a transparent incident medium; one that absorbs
                    // has R and |r|^2 apart by definition (tmmcore, Macleod Eq. 2.83).
                    if relative(values.magnitude_squared, r) > 1e-3 && r > 1e-6 {
                        let incident = design.material(design.incident_medium()).unwrap();
                        if incident.nk(lambda).k > 0.0 {
                            continue;
                        }
                    }
                    worst.check((values.magnitude_squared - r).abs(), || {
                        format!("{} {side:?} {pol:?} {lambda} nm", fixture.file)
                    });
                }
            }
        }
    }
    worst.report();
    assert!(compared > 200, "{compared}");
}

#[test]
fn a_bare_plate_delays_a_pulse_by_its_group_index() {
    let plate = design(PLATE);
    let evaluator =
        PhaseEvaluator::new(&plate, PhaseSide::Whole, Coefficient::Transmission, 0.0).unwrap();
    let silica = plate.material("builtin:SiO2").unwrap();
    for lambda in [450.0, 550.0, 800.0, 1200.0] {
        let point = evaluator.evaluate(lambda, PolarizationChoice::S);
        let values = point.values.expect("a value");
        // dn/dlambda by a fourth-order difference of the index, nm.
        let h = 1.0;
        let n = |x: f64| silica.nk(x).n;
        let slope = (-n(lambda + 2.0 * h) + 8.0 * n(lambda + h) - 8.0 * n(lambda - h)
            + n(lambda - 2.0 * h))
            / (12.0 * h);
        let group_index = n(lambda) - lambda * slope;
        let expected_fs = group_index * 2.0 * 1e6 / C_NM_PER_FS;
        assert!(
            relative(values.gd_fs, expected_fs) < 1e-8,
            "{lambda} nm: {} fs against {expected_fs} fs",
            values.gd_fs
        );
        // The phase the pulse carries is the substrate's: 2 pi n d / lambda.
        let phase = 2.0 * PI * n(lambda) * 2.0 * 1e6 / lambda;
        assert!(
            relative(values.substrate_phase_rad, -phase) < 1e-12,
            "{lambda} nm: {} against {}",
            values.substrate_phase_rad,
            -phase
        );
        // Silica does not absorb and its surfaces have no phase: the front and the
        // back add nothing to the group delay.
        assert!(values.magnitude_squared > 0.9 && values.magnitude_squared < 1.0);
    }
}

#[test]
fn delays_match_differences_of_the_phase_in_angular_frequency() {
    // Formula materials only, and BK7's k table is PCHIP on an axis whose knots are
    // far from these wavelengths, so the phase is smooth to the order differenced.
    let coated = design(COATED);
    let mut worst = Worst::new("delay against difference, fraction", 1.0);
    for side in [PhaseSide::Front, PhaseSide::Back] {
        for coefficient in [Coefficient::Reflection, Coefficient::Transmission] {
            for angle in [0.0, 35.0] {
                let evaluator = PhaseEvaluator::new(&coated, side, coefficient, angle).unwrap();
                for pol in [PolarizationChoice::S, PolarizationChoice::P] {
                    for lambda0 in [520.0, 633.0, 800.0] {
                        let omega0 = 2.0 * PI * C_NM_PER_FS / lambda0;
                        let step = 2e-4;
                        let at = |omega: f64| {
                            evaluator
                                .evaluate(2.0 * PI * C_NM_PER_FS / omega, pol)
                                .values
                                .expect("a value")
                        };
                        let base = at(omega0);
                        let wrap = |angle: f64| angle - 2.0 * PI * (angle / (2.0 * PI)).round();
                        let slope = |read: &dyn Fn(&tf_optics::PhaseValues) -> f64| {
                            (-read(&at(omega0 + 2.0 * step)) + 8.0 * read(&at(omega0 + step))
                                - 8.0 * read(&at(omega0 - step))
                                + read(&at(omega0 - 2.0 * step)))
                                / (12.0 * step)
                        };
                        let phase_slope =
                            (-wrap(at(omega0 + 2.0 * step).phase_rad - base.phase_rad)
                                + 8.0 * wrap(at(omega0 + step).phase_rad - base.phase_rad)
                                - 8.0 * wrap(at(omega0 - step).phase_rad - base.phase_rad)
                                + wrap(at(omega0 - 2.0 * step).phase_rad - base.phase_rad))
                                / (12.0 * step);
                        let label =
                            format!("{side:?} {coefficient:?} {angle} deg {pol:?} {lambda0} nm");
                        // Round-off of the phase over the step, 1e-16 / 2e-4, and a
                        // truncation of the stencil of (2e-4 / 0.03)^4 for these
                        // smooth stacks: 1e-6 of max(1, the size of the quantity).
                        let mut check = |got: f64, want: f64, what: &str| {
                            worst.check((got - want).abs() / (1e-6 * got.abs().max(1.0)), || {
                                format!("{label} {what}")
                            });
                        };
                        check(base.gd_fs, -phase_slope, "GD from the phase");
                        check(base.gdd_fs2, slope(&|v| v.gd_fs), "GDD from GD");
                        check(base.tod_fs3, slope(&|v| v.gdd_fs2), "TOD from GDD");
                    }
                }
            }
        }
    }
    worst.report();
}

#[test]
fn normal_incidence_average_matches_both_polarizations() {
    let coated = design(COATED);
    for angle in [0.0, -0.0] {
        for (side, coefficient) in [
            (PhaseSide::Front, Coefficient::Reflection),
            (PhaseSide::Front, Coefficient::Transmission),
            (PhaseSide::Back, Coefficient::Reflection),
            (PhaseSide::Back, Coefficient::Transmission),
            (PhaseSide::Whole, Coefficient::Transmission),
        ] {
            let evaluator = PhaseEvaluator::new(&coated, side, coefficient, angle).unwrap();
            for wavelength in [350.0, 520.0, 633.0, 800.0, 2500.0] {
                let s = evaluator.evaluate(wavelength, PolarizationChoice::S);
                assert!(s.values.is_ok(), "{s:?}");
                assert_eq!(s, evaluator.evaluate(wavelength, PolarizationChoice::P));
                assert_eq!(
                    s,
                    evaluator.evaluate(wavelength, PolarizationChoice::Average)
                );
            }
        }
    }

    let matched = design(&PLATE.replace("builtin:SiO2", "builtin:Air"));
    let evaluator =
        PhaseEvaluator::new(&matched, PhaseSide::Front, Coefficient::Reflection, 0.0).unwrap();
    let s = evaluator.evaluate(550.0, PolarizationChoice::S);
    let p = evaluator.evaluate(550.0, PolarizationChoice::P);
    let average = evaluator.evaluate(550.0, PolarizationChoice::Average);
    assert!(s.values.is_err());
    assert_eq!(average.values, s.values);
    assert_eq!(average.values, p.values);
    assert_eq!(average.continuous_order, None);
}

#[test]
fn a_material_that_does_not_resolve_is_an_error_and_not_air() {
    let broken = design(&COATED.replace("builtin:SiO2", "builtin:NoSuchMaterial"));
    assert!(matches!(
        PhaseEvaluator::new(&broken, PhaseSide::Front, Coefficient::Reflection, 0.0),
        Err(OpticsError::Design(_))
    ));
}

#[test]
fn a_wavelength_that_is_not_positive_has_no_value_and_says_why() {
    let coated = design(COATED);
    let evaluator =
        PhaseEvaluator::new(&coated, PhaseSide::Front, Coefficient::Reflection, 0.0).unwrap();
    let point = evaluator.evaluate(-5.0, PolarizationChoice::S);
    let reason = point.values.expect_err("no value");
    assert!(!reason.is_empty());
}

#[test]
fn the_spectrum_has_the_grid_the_window_builds_and_one_value_per_point() {
    let coated = design(COATED);
    let evaluator =
        PhaseEvaluator::new(&coated, PhaseSide::Front, Coefficient::Reflection, 0.0).unwrap();
    let s = delay_spectrum(&evaluator, PolarizationChoice::Average, 450.0, 750.0, false);
    // 300 nm at 0.2 nm is 1500 intervals, plus the points the minima of |r|^2 add.
    assert_eq!(s.base_point_count, 1501);
    assert_eq!(s.wavelengths_nm.len(), 1501 + s.adaptive_point_count);
    for column in [
        &s.phase_deg,
        &s.gd_fs,
        &s.gdd_fs2,
        &s.tod_fs3,
        &s.cdc_fs_per_nm,
        &s.magnitude_squared,
    ] {
        assert_eq!(column.len(), s.wavelengths_nm.len());
    }
    assert_eq!(s.outside_range.len(), s.wavelengths_nm.len());
    assert!(s.wavelengths_nm.windows(2).all(|w| w[0] < w[1]));
    assert!(s.invalid.is_empty());
    // The phase is continuous: no step of more than a half turn between neighbours
    // where the coefficient is not near a zero.
    let jumps = s
        .phase_deg
        .windows(2)
        .zip(s.magnitude_squared.windows(2))
        .filter(|(p, m)| (p[1] - p[0]).abs() > 180.0 && m[0].min(m[1]) > 1e-3)
        .count();
    assert_eq!(jumps, 0);
    // The range in either order.
    let swapped = delay_spectrum(&evaluator, PolarizationChoice::Average, 750.0, 450.0, false);
    assert_eq!(swapped.wavelengths_nm, s.wavelengths_nm);
    // A preview takes the coarse grid and no refinement.
    let preview = delay_spectrum(&evaluator, PolarizationChoice::Average, 450.0, 750.0, true);
    assert_eq!(preview.wavelengths_nm.len(), 301);
    assert_eq!(preview.adaptive_point_count, 0);
}
