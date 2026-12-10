//! Ranges and coverage of the built-in library against the JavaScript's
//! `materialRange.js`: each material's range, then for lists of materials and
//! spans the offenders, the covered span, the clamped range and wavelength, and the
//! uncovered regions.

mod common;

use common::data;
use serde::Deserialize;
use tf_materials::{
    Library, Material, clamp_lambda_to_covered, clamp_to_covered, materials_range_coverage,
    uncovered_material_regions,
};

#[derive(Deserialize)]
struct File {
    library: Vec<LibraryRange>,
    coverage: Vec<Coverage>,
}

#[derive(Deserialize)]
struct LibraryRange {
    id: String,
    range_nm: Option<[f64; 2]>,
}

#[derive(Deserialize)]
struct Coverage {
    label: String,
    ids: Vec<String>,
    evaluated: [f64; 2],
    offenders: Vec<Offender>,
    covered: Option<[f64; 2]>,
    clamped: Option<[f64; 2]>,
    clamped_lambda: Vec<(f64, Option<f64>)>,
    regions: Vec<Region>,
}

#[derive(Deserialize)]
struct Offender {
    id: String,
    name: String,
    range_nm: [f64; 2],
    held_flat: bool,
}

#[derive(Deserialize)]
struct Region {
    x0: f64,
    x1: f64,
    materials: Vec<String>,
}

/// Absolute, in nm. A range from a record in um passes through a multiplication by
/// 1000 on each side, and BK7's k table is in nm in the JavaScript and in um here.
const TOLERANCE_NM: f64 = 1e-9;

fn close(a: [f64; 2], b: [f64; 2]) -> bool {
    a.iter().zip(b).all(|(a, b)| (a - b).abs() < TOLERANCE_NM)
}

fn close_optional(a: Option<[f64; 2]>, b: Option<[f64; 2]>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => close(a, b),
        _ => false,
    }
}

#[test]
fn the_range_of_each_built_in_material_matches() {
    let file: File = data("range.json");
    let library = Library::builtin();
    assert_eq!(file.library.len(), library.materials().len());
    for expected in &file.library {
        let got = library.get(&expected.id).unwrap().range_nm();
        assert!(
            close_optional(got, expected.range_nm),
            "{}: {got:?} against {:?}",
            expected.id,
            expected.range_nm
        );
    }
}

#[test]
fn bk7_is_cut_by_its_k_table() {
    let range = Library::builtin().get("BK7").unwrap().range_nm().unwrap();
    assert!(close(range, [310.0, 2500.0]), "{range:?}");
}

#[test]
fn coverage_matches_the_javascript() {
    let file: File = data("range.json");
    let library = Library::builtin();
    let mut with_offenders = 0;
    for case in &file.coverage {
        let materials: Vec<(&str, &Material)> = case
            .ids
            .iter()
            .map(|id| (id.as_str(), library.get(id).unwrap()))
            .collect();
        let at = |what: &str| format!("{} over {:?}: {what}", case.label, case.evaluated);

        let coverage = materials_range_coverage(&materials, case.evaluated);
        assert_eq!(
            coverage.offenders.len(),
            case.offenders.len(),
            "{}",
            at("offenders")
        );
        for (got, expected) in coverage.offenders.iter().zip(&case.offenders) {
            assert_eq!(
                (&got.id, &got.name, got.held_flat),
                (&expected.id, &expected.name, expected.held_flat),
                "{}",
                at("offender")
            );
            assert!(
                close(got.range_nm, expected.range_nm),
                "{}",
                at("offender range")
            );
        }
        assert!(
            close_optional(coverage.covered, case.covered),
            "{}",
            at("covered")
        );
        with_offenders += usize::from(!case.offenders.is_empty());

        // The clamps follow from `covered`; both sides start from the same value.
        let clamped = clamp_to_covered(coverage.covered, case.evaluated);
        assert!(
            close_optional(clamped, case.clamped),
            "{}: {clamped:?} against {:?}",
            at("clamped"),
            case.clamped
        );
        for &(lambda, expected) in &case.clamped_lambda {
            let got = clamp_lambda_to_covered(coverage.covered, lambda);
            assert_eq!(
                got.is_some(),
                expected.is_some(),
                "{}",
                at(&format!("clamped wavelength {lambda}"))
            );
            if let (Some(g), Some(e)) = (got, expected) {
                assert!(
                    (g - e).abs() < TOLERANCE_NM,
                    "{}",
                    at(&format!("clamped wavelength {lambda}"))
                );
            }
        }

        let regions = uncovered_material_regions(&materials, case.evaluated);
        assert_eq!(regions.len(), case.regions.len(), "{}", at("regions"));
        for (got, expected) in regions.iter().zip(&case.regions) {
            assert!(
                close([got.from_nm, got.to_nm], [expected.x0, expected.x1]),
                "{}",
                at("region")
            );
            assert_eq!(
                got.materials,
                expected.materials,
                "{}",
                at("region materials")
            );
        }
    }
    println!(
        "  {} cases, {with_offenders} with a material short of the span",
        file.coverage.len()
    );
    assert!(with_offenders > 10);
}
