use num_complex::Complex64;
use serde_json::json;
use tf_design::Design;
use tf_monitor::{Side, turning_sensitivity};

#[test]
fn lab_hfo2_mirror_with_its_active_dispersion_fit_has_eight_estimates() {
    let design = Design::from_json(include_str!(
        "../../tf-design/tests/data/designs/dispersion-fit-active.tfs"
    ))
    .unwrap();
    let rows = turning_sensitivity(&design, Side::Front).unwrap();
    // Same real indices, k=0 in the films. Keep the BK7 substrate as measured.
    let dielectric_control = [
        2.140945, 1.630106, 1.782876, 1.059041, 2.291643, 1.061970, 3.559628, 1.393193,
    ];
    assert_eq!(rows.len(), 9);
    for (row, control) in rows.iter().zip(dielectric_control) {
        assert_eq!(row.status, "dielectricEstimate");
        assert!((row.sensitivity.unwrap() - control).abs() < 0.001);
    }
    assert_eq!((rows[8].status, rows[8].sensitivity), ("last", None));
}

#[test]
fn propagation_loss_depends_on_thickness_on_either_side_of_the_boundary() {
    let glass = json!({"formulaNum":102, "coefficients":[1.52]});
    let low = json!({"formulaNum":102, "coefficients":[1.5]});
    let high = json!({"formulaNum":-1, "tabData":[[500,2,0.00001],[700,2,0.00001]]});
    for high_first in [true, false] {
        for (qw, expected) in [(1, "dielectricEstimate"), (151, "absorbing")] {
            let h = json!({"material":"H", "thickness":75 * qw});
            let l = json!({"material":"L", "thickness":100});
            let layers = if high_first { [h, l] } else { [l, h] };
            let design = Design::from_json(
                &json!({"referenceWavelength":600,
                "substrate":{"material":"glass"}, "materials":{"glass":glass,"L":low,"H":high},
                "backLayers":layers})
                .to_string(),
            )
            .unwrap();
            let rows = turning_sensitivity(&design, Side::Back).unwrap();
            assert_eq!(rows[0].status, expected, "high_first={high_first}, QW={qw}");
            assert_eq!(rows[0].sensitivity.is_some(), qw == 1);
        }
    }
}

// Essential Macleod 11.09, 21 Layer Longwave Pass Filter at 600 nm.
// The two terminal TiO2 layers are eighth waves. The reference graph numbers
// from air, while TFStudio numbers from the glass.
#[test]
fn longwave_pass_matches_the_reference_bars_on_either_face() {
    let high = 2.2917513264501097;
    let low = 1.4580755017529412;
    let mut layers = Vec::new();
    for i in 0..21 {
        let (id, index) = if i % 2 == 0 { ("H", high) } else { ("L", low) };
        let fraction = if i == 0 || i == 20 { 0.125 } else { 0.25 };
        layers.push(json!({"material":id, "thickness":600.0*fraction/index}));
    }
    let constant = |n: f64| json!({"formulaNum":102,"coefficients":[n]});
    let source = json!({"referenceWavelength":600,"substrate":{"material":"glass"},
        "materials":{"glass":constant(1.51633005600888),"H":constant(high),"L":constant(low)},
        "frontLayers":layers,"backLayers":layers});
    let design = Design::from_json(&source.to_string()).unwrap();
    for side in [Side::Front, Side::Back] {
        let rows = turning_sensitivity(&design, side).unwrap();
        assert_eq!(rows.len(), 21);
        assert_eq!(rows[0].status, "nonIntegral");
        assert_eq!(rows[20].status, "last");
        for (index, bar) in [(19, 531.0), (18, 1330.0), (17, 215.0), (16, 539.0)] {
            assert!((rows[index].sensitivity.unwrap() - bar).abs() < 1.0);
        }
    }
}

#[test]
fn zero_sensitivity_and_inapplicable_endpoints_remain_distinct() {
    let constant = |n: f64| json!({"formulaNum":102,"coefficients":[n]});
    let film = |material: &str, thickness: f64| json!({"material":material, "thickness":thickness});
    // Both sides deposit the same sequence, with the first two films of the
    // same index. The perturbed boundary between them produces zero shift.
    let back = vec![
        film("H", 75.0),
        film("H", 150.0),
        film("L", 70.0),
        film("H", 75.0),
    ];
    let front: Vec<_> = back.iter().rev().collect();
    let design = Design::from_json(
        &json!({"referenceWavelength":600,"substrate":{"material":"L"},
        "materials":{"H":constant(2.0),"L":constant(1.5)},
        "frontLayers":front,"backLayers":back})
        .to_string(),
    )
    .unwrap();
    for side in [Side::Front, Side::Back] {
        let rows = turning_sensitivity(&design, side).unwrap();
        assert_eq!(rows[0].sensitivity, Some(0.0));
        assert!(rows[1].sensitivity.unwrap() > 0.0);
        assert_eq!((rows[2].status, rows[2].sensitivity), ("nonIntegral", None));
        assert_eq!((rows[3].status, rows[3].sensitivity), ("last", None));
    }
}

#[test]
fn flat_absorbing_and_undefined_turns_explain_the_missing_score() {
    let constant = |n: f64| json!({"formulaNum":102, "coefficients":[n]});
    let absorbing = json!({"formulaNum":-1, "tabData":[[500.0,2.0,0.1],[700.0,2.0,0.1]]});
    for (glass, following, status) in [
        (2.0, constant(1.7), "flat"),
        (1.5, constant(4.0 / 1.5), "singular"),
        (1.5, absorbing, "absorbing"),
    ] {
        let design = Design::from_json(
            &json!({"referenceWavelength":600,"substrate":{"material":"glass"},
                "materials":{"glass":constant(glass),"H":constant(2.0),"next":following},
                "frontLayers":[{"material":"next","thickness":60},{"material":"H","thickness":75}]
            })
            .to_string(),
        )
        .unwrap();
        let rows = turning_sensitivity(&design, Side::Front).unwrap();
        assert_eq!((rows[0].sensitivity, rows[0].status), (None, status));
        assert!(turning_sensitivity(&design, Side::Back).unwrap().is_empty());
    }
}

#[test]
fn agrees_with_a_small_phase_error_at_a_quarter_wave_turn() {
    let constant = |n: f64| json!({"formulaNum":102, "coefficients":[n]});
    let (a, b, substrate) = (2.0, 1.5, 1.52);
    let design = Design::from_json(
        &json!({"referenceWavelength":600,"substrate":{"material":"glass"},
            "materials":{"glass":constant(substrate),"L":constant(b),"H":constant(a)},
            "frontLayers":[{"material":"L","thickness":100},{"material":"H","thickness":75}]
        })
        .to_string(),
    )
    .unwrap();
    let predicted = turning_sensitivity(&design, Side::Front).unwrap()[0]
        .sensitivity
        .unwrap();
    // Grow the first film past its turn. Rotate the resulting admittance on
    // the second film's circle to its real-axis intercept and read the shift.
    let (sin, cos) = (std::f64::consts::FRAC_PI_2 + 0.001).sin_cos();
    let z = Complex64::new(substrate * cos, a * sin) / Complex64::new(cos, substrate / a * sin);
    let y = a * a / substrate;
    let c = (z.norm_sqr() + b * b) / (2.0 * z.re);
    let shifted = c + (c * c - b * b).sqrt();
    let reflectance = |y: Complex64| ((1.0 - y) / (1.0 + y)).norm_sqr();
    let signal_error = reflectance(z) - reflectance(y.into());
    let observed = ((shifted / y).ln() / signal_error).abs();
    assert!((predicted - observed).abs() < 1e-6);
}
