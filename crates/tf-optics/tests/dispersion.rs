//! The jet of n + ik in angular frequency against what the JavaScript app's
//! `materialOmegaResponse` gives, for every built-in material and for the catalog
//! records of `tf-materials`' tests (formulas with and without a k table, tables
//! under both rules, pages of the refractiveindex.info database), at a wavelength
//! grid, at each knot of a table on either side and averaged, and inside or outside
//! the data of each. `tools/reference/dispersion.mjs` records it.
//!
//! The JavaScript differentiates a formula in jets of frequency directly. Here a
//! formula is differentiated in wavelength and composed with `lambda(w) = 2 pi c /
//! w`, which is the same series to third order: the two differ by round-off.

mod common;

use common::{Worst, data};
use num_complex::Complex64;
use serde::Deserialize;
use std::path::PathBuf;
use tf_materials::{Library, Material, MaterialRecord};
use tf_optics::{KnotSide, index_jet};

type RecordedJet = [[f64; 2]; 4];

#[derive(Deserialize)]
struct File {
    builtin: Vec<Recorded>,
    records: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    id: String,
    wavelengths_nm: Vec<f64>,
    jets: Vec<Option<RecordedJet>>,
    in_range: Vec<bool>,
    on_knot: Vec<bool>,
    knots_nm: Vec<f64>,
    left: Vec<Option<RecordedJet>>,
    right: Vec<Option<RecordedJet>>,
    mean: Vec<Option<RecordedJet>>,
}

#[derive(Deserialize)]
struct Records {
    cases: Vec<RecordCase>,
}

#[derive(Deserialize)]
struct RecordCase {
    label: String,
    record: MaterialRecord,
    resolves: bool,
}

/// The catalog records `tf-materials` records, by label.
fn catalog_records() -> Vec<RecordCase> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tf-materials")
        .join("tests")
        .join("data")
        .join("records.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    let records: Records = serde_json::from_str(&text).unwrap();
    records.cases
}

/// How far a jet is from the recorded one, as a fraction of an allowance of
/// `absolute + relative |recorded|` per coefficient, where the coefficients are
/// those of the jet of n + ik in w (rad/fs) with the wavelength in nm.
fn jet_distance(got: &tmmcore::Jet, want: &RecordedJet) -> f64 {
    got.0
        .iter()
        .zip(want)
        .map(|(g, w)| {
            let w = Complex64::new(w[0], w[1]);
            let size = w.norm();
            // The first order is n itself and the others fall off by orders of
            // magnitude, so the allowance is relative to each coefficient, with a
            // floor for one that is zero or round-off.
            (g - w).norm() / (1e-16 + 1e-9 * size)
        })
        .fold(0.0, f64::max)
}

#[test]
fn jets_match_the_javascript() {
    let file: File = data("dispersion.json");
    let library = Library::builtin();
    let records = catalog_records();
    // The allowance is 1e-9 of each coefficient plus a floor of 1e-16 for one that is
    // zero. The worst difference seen is 4e-10, in a third-order coefficient: the two
    // ways of differentiating round differently there.
    let mut worst = Worst::new("jet coefficient, fraction", 1.0);
    let mut sides = Worst::new("jet at a knot, fraction", 1.0);
    let (mut compared, mut without, mut flags, mut knots, mut materials) = (0, 0, 0, 0, 0);
    let all = file
        .builtin
        .iter()
        .map(|r| (r, "built-in"))
        .chain(file.records.iter().map(|r| (r, "record")));
    for (recorded, kind) in all {
        let material: Material = if kind == "built-in" {
            library
                .get(&recorded.id)
                .expect("a library material")
                .clone()
        } else {
            let case = records
                .iter()
                .find(|c| c.label == recorded.id && c.resolves)
                .unwrap_or_else(|| panic!("record {}", recorded.id));
            Material::from_record(case.record.clone())
                .unwrap_or_else(|e| panic!("{}: {e}", recorded.id))
        };
        materials += 1;
        for (i, &lambda) in recorded.wavelengths_nm.iter().enumerate() {
            let at = || format!("{kind} {} at {lambda} nm", recorded.id);
            let got = index_jet(&material, lambda, None);
            match (&got, &recorded.jets[i]) {
                (None, None) => without += 1,
                (Some(g), Some(w)) => {
                    compared += 1;
                    worst.check(jet_distance(&g.jet, w), at);
                    assert_eq!(g.in_range, recorded.in_range[i], "{}: in range", at());
                    assert_eq!(g.on_knot, recorded.on_knot[i], "{}: on a knot", at());
                    flags += 1;
                }
                // A Sellmeier fit is differentiated in the JavaScript through a complex square
                // root, which gives a jet where n^2 is negative. There n is NaN: no spectrum
                // can be computed, and this crate gives no derivatives.
                (None, Some(_)) if !material.has_index_at(lambda) => without += 1,
                (got, want) => panic!(
                    "{}: got {}, the JavaScript gives {}",
                    at(),
                    got.map_or("no jet", |_| "a jet"),
                    want.map_or("no jet", |_| "a jet"),
                ),
            }
        }
        for (i, &lambda) in recorded.knots_nm.iter().enumerate() {
            let at = |what: &str| format!("{kind} {} at the knot {lambda} nm, {what}", recorded.id);
            for (side, want, what) in [
                (Some(KnotSide::Left), &recorded.left[i], "left"),
                (Some(KnotSide::Right), &recorded.right[i], "right"),
                (None, &recorded.mean[i], "mean"),
            ] {
                match (index_jet(&material, lambda, side), want) {
                    (Some(g), Some(w)) => {
                        knots += 1;
                        sides.check(jet_distance(&g.jet, w), || at(what));
                    }
                    (None, None) => {}
                    (None, Some(_)) if !material.has_index_at(lambda) => {}
                    _ => panic!("{}: a jet on one side only", at(what)),
                }
            }
        }
    }
    println!(
        "{materials} materials, {compared} jets compared, {without} with no jet in both, {flags} range flags, {knots} knot values"
    );
    worst.report();
    sides.report();
    assert!(compared > 3000 && without > 0 && knots > 100);
}
