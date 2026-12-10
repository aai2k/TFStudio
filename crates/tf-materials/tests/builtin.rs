//! The built-in library: its materials, their names, colours and groups, and n
//! and k of each against the JavaScript's `getNK` on a grid that runs from 100 nm to
//! 50 um, through every table knot and the middle and quarter points of each piece.

mod common;

use common::{Worst, data, relative_or_missing};
use serde::Deserialize;
use tf_materials::{GROUPS, Library};

#[derive(Deserialize)]
struct File {
    materials: Vec<Grid>,
}

#[derive(Deserialize)]
struct Grid {
    id: String,
    name: String,
    group: String,
    color: String,
    wavelengths_nm: Vec<f64>,
    n: Vec<Option<f64>>,
    k: Vec<Option<f64>>,
}

const IDS: [&str; 24] = [
    "Air",
    "H2O",
    "NOA61",
    "EVA",
    "SiO2",
    "BK7",
    "PMMA",
    "MgF2",
    "Al2O3",
    "TiO2",
    "Ta2O5",
    "Ta2O5_Gao",
    "Nb2O5",
    "HfO2",
    "ZrO2",
    "ZnS",
    "ZnSe",
    "Si",
    "Ge",
    "Al",
    "Au",
    "Ag",
    "Cr",
    "ITO",
];

#[test]
fn the_library_holds_the_materials_in_order() {
    let library = Library::builtin();
    let ids: Vec<&str> = library.materials().iter().map(|m| m.id()).collect();
    assert_eq!(ids, IDS);
    for material in library.materials() {
        let group = material.record().group.as_deref().unwrap();
        assert!(GROUPS.contains(&group), "{}: group {group}", material.id());
        assert!(
            !material.record().comment.is_empty(),
            "{} has no description",
            material.id()
        );
    }
    assert!(library.get("Vacuum").is_none());
}

#[test]
fn names_colours_and_groups_match_the_javascript() {
    let file: File = data("builtin_nk.json");
    let library = Library::builtin();
    assert_eq!(file.materials.len(), IDS.len());
    for grid in &file.materials {
        let material = library
            .get(&grid.id)
            .unwrap_or_else(|| panic!("{} missing", grid.id));
        let record = material.record();
        assert_eq!(material.name(), grid.name, "{} name", grid.id);
        assert_eq!(
            record.group.as_deref(),
            Some(grid.group.as_str()),
            "{} group",
            grid.id
        );
        assert_eq!(
            record.color.as_deref(),
            Some(grid.color.as_str()),
            "{} colour",
            grid.id
        );
    }
}

#[test]
fn n_and_k_match_the_javascript_on_a_grid() {
    let file: File = data("builtin_nk.json");
    let library = Library::builtin();
    // Relative. A table is read with the same arithmetic as the JavaScript and a
    // formula with the same operations, so n is identical on the machine that
    // recorded it; 1e-12 leaves room for another libm's `pow` (the Sellmeier
    // materials use none, NOA 61 does). k differs only for BK7, whose k table is on
    // an axis in nm in the JavaScript and in um here, which moves PCHIP by an ulp.
    let mut worst_n = Worst::new("n", 1e-12);
    let mut worst_k = Worst::new("k", 1e-14);
    let mut points = 0;
    for grid in &file.materials {
        let material = library.get(&grid.id).unwrap();
        for (i, &lambda) in grid.wavelengths_nm.iter().enumerate() {
            let nk = material.nk(lambda);
            worst_n.check(relative_or_missing(nk.n, grid.n[i]), || {
                format!("{} n at {lambda} nm", grid.id)
            });
            worst_k.check(relative_or_missing(nk.k, grid.k[i]), || {
                format!("{} k at {lambda} nm", grid.id)
            });
            points += 1;
        }
    }
    worst_n.report();
    worst_k.report();
    println!(
        "  {points} wavelengths in {} materials",
        file.materials.len()
    );
    assert!(points > 6000);
}

#[test]
fn air_is_exactly_one() {
    let air = Library::builtin().get("Air").unwrap();
    for lambda in [1.0, 550.0, 1e6] {
        assert_eq!(
            air.nk(lambda).complex(),
            num_complex::Complex64::new(1.0, 0.0)
        );
    }
    assert_eq!(air.range_nm(), None);
}

#[test]
fn the_glasses_give_their_catalog_indices() {
    let library = Library::builtin();
    // n_d, at the helium d line 587.5618 nm: SCHOTT N-BK7 1.5168; fused silica,
    // Malitson 1965, 1.4585.
    let n_d = |id: &str| library.get(id).unwrap().nk(587.5618).n;
    assert!((n_d("BK7") - 1.5168).abs() < 1e-4);
    assert!((n_d("SiO2") - 1.4585).abs() < 1e-4);
}

#[test]
fn pmma_matches_the_published_solar_abbe_number() {
    let pmma = Library::builtin().get("PMMA").unwrap();
    let n = |lambda| pmma.nk(lambda).n;
    let solar_abbe = (n(990.0) - 1.0) / (n(380.0) - n(1600.0));
    // Languy et al., Eq. (14) and Table 3, PMMA #1.
    assert!((solar_abbe - 15.561).abs() < 0.0005);
    assert!((n(587.562) - 1.4918).abs() < 5e-5);
    assert_eq!(pmma.nk(550.0).k, 0.0);
}

#[test]
fn a_metal_absorbs_and_a_glass_does_not() {
    let library = Library::builtin();
    assert!(library.get("Ag").unwrap().nk(550.0).k > 1.0);
    assert!(library.get("SiO2").unwrap().nk(550.0).k == 0.0);
    assert!(
        library.get("BK7").unwrap().nk(550.0).k > 0.0,
        "BK7 carries the k of its internal transmittance"
    );
}

#[test]
fn the_embedded_file_is_a_valid_catalog() {
    let text = include_str!("../data/builtin.json");
    let library = Library::from_json(text).unwrap();
    assert_eq!(library.materials().len(), IDS.len());
    assert!(Library::from_json("{").is_err());
    assert!(Library::from_json(r#"{"materials":[{"id":"x","formulaNum":14}]}"#).is_err());
}
