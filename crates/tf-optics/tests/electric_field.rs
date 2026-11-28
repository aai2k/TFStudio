//! The electric field of every design file in the JavaScript app's test corpus against
//! what its Electric Field window computes (`computeProfile`): the front and the back
//! coating where a design has layers on it, in s, p and natural light, at three
//! wavelengths and angles each. `tools/reference/electric_field.mjs` records them.
//!
//! The materials are resolved here as for a spectrum, so this also holds the order the
//! back layers are taken in, the index read at the wavelength and at the reference
//! wavelength, and the layers that take part to the JavaScript's.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use tf_design::Design;
use tf_optics::{FieldPolarization, FieldProfile, FieldSide, design_field};

#[derive(Deserialize)]
struct File {
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    cases: Vec<RecordedCase>,
}

#[derive(Deserialize)]
struct RecordedCase {
    side: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    s: Option<RecordedProfile>,
    p: Option<RecordedProfile>,
    avg: Option<RecordedProfile>,
    incident_index: Option<f64>,
    reference_nm: f64,
    layers: Vec<RecordedLayer>,
}

#[derive(Deserialize)]
struct RecordedProfile {
    z_nm: Vec<Option<f64>>,
    e2: Vec<Option<f64>>,
    e2_tangential: Vec<Option<f64>>,
    e2_normal: Vec<Option<f64>>,
    layer_bounds_nm: Vec<Option<f64>>,
    layer_count: usize,
}

#[derive(Deserialize)]
struct RecordedLayer {
    material_id: String,
    thickness_nm: f64,
    reference_index: Option<f64>,
}

const POINTS_PER_LAYER: usize = 10;

/// The field is the same arithmetic as the JavaScript's on the same indices, and the
/// indices are the same to the last bit for the materials these designs use (tf-materials'
/// tests), so what differs is the platform's libm. The worst difference seen is about
/// 1e-14 relative; the allowance is 1e-12, which leaves room for another libm.
const RELATIVE: f64 = 1e-12;

fn fraction(got: f64, want: f64, absolute: f64) -> f64 {
    if got == want || (got.is_nan() && want.is_nan()) {
        0.0
    } else {
        (got - want).abs() / (absolute + RELATIVE * want.abs())
    }
}

fn compare(got: &FieldProfile, want: &RecordedProfile, at: &str, worst: &mut Worst) {
    assert_eq!(got.layer_count, want.layer_count, "{at}");
    let columns = [
        ("z", &got.z_nm, &want.z_nm),
        ("|E|^2", &got.e2, &want.e2),
        ("|E_t|^2", &got.e2_tangential, &want.e2_tangential),
        ("|E_n|^2", &got.e2_normal, &want.e2_normal),
        ("bounds", &got.layer_bounds_nm, &want.layer_bounds_nm),
    ];
    for (what, g, w) in columns {
        assert_eq!(g.len(), w.len(), "{at}: {what}");
        for (i, (&g, w)) in g.iter().zip(w).enumerate() {
            worst.check(fraction(g, w.unwrap_or(f64::NAN), 1e-300), || {
                format!("{at} {what}[{i}]")
            });
        }
    }
}

#[test]
fn fields_match_the_electric_field_window() {
    let file: File = data("electric_field.json");
    let mut worst = Worst::new("|E|^2, fraction of the allowance", 1.0);
    let mut profiles = 0;
    for recorded in &file.designs {
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        for case in &recorded.cases {
            let at = format!(
                "{} {} {} nm {} deg {}",
                recorded.name, case.side, case.wavelength_nm, case.angle_deg, case.polarization
            );
            let side = if case.side == "front" {
                FieldSide::Front
            } else {
                FieldSide::Back
            };
            let polarization = match case.polarization.as_str() {
                "s" => FieldPolarization::S,
                "p" => FieldPolarization::P,
                _ => FieldPolarization::Average,
            };
            let got = design_field(
                &design,
                side,
                case.wavelength_nm,
                case.angle_deg,
                polarization,
                None,
                POINTS_PER_LAYER,
            )
            .unwrap_or_else(|e| panic!("{at}: {e}"))
            .unwrap_or_else(|| panic!("{at}: no field"));

            assert_eq!(
                got.reference_nm, case.reference_nm,
                "{at}: reference wavelength"
            );
            worst.check(
                fraction(
                    got.incident_index,
                    case.incident_index.unwrap_or(f64::NAN),
                    0.0,
                ),
                || format!("{at} incident index"),
            );
            assert_eq!(got.layers.len(), case.layers.len(), "{at}: layers");
            for (g, w) in got.layers.iter().zip(&case.layers) {
                assert_eq!(g.material_id, w.material_id, "{at}");
                assert_eq!(g.thickness_nm, w.thickness_nm, "{at}");
                worst.check(
                    fraction(
                        g.reference_index,
                        w.reference_index.unwrap_or(f64::NAN),
                        0.0,
                    ),
                    || format!("{at} index at the reference wavelength"),
                );
            }
            for (got, want, name) in [
                (&got.s, &case.s, "s"),
                (&got.p, &case.p, "p"),
                (&got.average, &case.avg, "average"),
            ] {
                assert_eq!(
                    got.is_some(),
                    want.is_some(),
                    "{at}: the {name} profile is there"
                );
                if let (Some(g), Some(w)) = (got, want) {
                    compare(g, w, &format!("{at} {name}"), &mut worst);
                    profiles += 1;
                }
            }
        }
    }
    println!("{profiles} profiles");
    worst.report();
    assert!(profiles > 100, "{profiles}");
}

#[test]
fn a_side_with_no_layer_that_takes_part_has_no_field() {
    let mut design = Design::new("bare");
    for side in [FieldSide::Front, FieldSide::Back] {
        let field =
            design_field(&design, side, 550.0, 0.0, FieldPolarization::S, None, 10).unwrap();
        assert!(field.is_none());
    }
    // A layer of no thickness lists but does not take part.
    design.front_layers = vec![tf_design::Layer::new("builtin:SiO2", 0.0)];
    assert!(
        design_field(
            &design,
            FieldSide::Front,
            550.0,
            0.0,
            FieldPolarization::S,
            None,
            10
        )
        .unwrap()
        .is_none()
    );
}

#[test]
fn the_reference_wavelength_is_the_one_asked_for_then_the_design_s_then_the_field_s() {
    let mut design = Design::new("ref");
    design.front_layers = vec![tf_design::Layer::new("builtin:SiO2", 90.0)];
    let at = |design: &Design, reference: Option<f64>| {
        design_field(
            design,
            FieldSide::Front,
            600.0,
            0.0,
            FieldPolarization::S,
            reference,
            10,
        )
        .unwrap()
        .unwrap()
        .reference_nm
    };
    assert_eq!(at(&design, Some(700.0)), 700.0);
    assert_eq!(at(&design, None), design.reference_wavelength_nm.unwrap());
    design.reference_wavelength_nm = None;
    assert_eq!(at(&design, None), 600.0);
    assert_eq!(at(&design, Some(0.0)), 600.0);
}
