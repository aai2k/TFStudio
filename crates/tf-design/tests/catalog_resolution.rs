//! What serves each material of the JavaScript app's design corpus, against the JavaScript
//! app (`resolveDesignMaterial`, recorded by `tools/reference/catalogs.mjs`), under the
//! catalogs each fixture is tested with: a catalog that holds the id, the design's own
//! copy, a copy written from another catalog, and none of them.
//!
//! The corpus holds one fixture per way an id can resolve: a user catalog the design carries
//! no copy of, a copy with no stamp, a copy stamped by another catalog with the same n,k and
//! with other n,k, a catalog that is not there, a bare built-in id and a missing one.

use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use tf_design::{Design, MaterialStatus, load_catalogs};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    fixture: String,
    variant: String,
    catalogs: Option<String>,
    materials: BTreeMap<String, Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    status: String,
    name: String,
    #[serde(default)]
    conflict: bool,
    nk: Option<Vec<[Value; 3]>>,
}

fn data(relative: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join(relative)
}

/// The label of an id: what follows its catalog.
fn label(id: &str) -> &str {
    id.split_once(':').map_or(id, |(_, name)| name)
}

#[test]
fn every_material_of_the_corpus_is_served_as_the_javascript_app_serves_it() {
    let text = std::fs::read_to_string(data("catalog_resolution.json")).unwrap();
    let file: File = serde_json::from_str(&text).unwrap();
    let (mut cases, mut materials, mut worst) = (0, 0, 0.0_f64);
    for case in &file.cases {
        let at = format!("{}/{}", case.fixture, case.variant);
        let mut design = Design::read(&data(&format!("designs/{}.tfs", case.fixture))).unwrap();
        if let Some(folder) = &case.catalogs {
            let load = load_catalogs(&data(&format!("catalogs/{folder}")));
            assert!(load.unreadable.is_empty(), "{at}: {:?}", load.unreadable);
            assert!(!load.catalogs.is_empty(), "{at}: no catalogs read");
            design.catalogs = Some(Arc::new(load.catalogs));
        }
        cases += 1;
        for (id, want) in &case.materials {
            materials += 1;
            let status = design.material_status(id);
            let (name, conflict) = match status {
                MaterialStatus::Unset => ("unset", false),
                MaterialStatus::Catalog => ("catalog", false),
                MaterialStatus::Embedded => ("embedded", false),
                MaterialStatus::EmbeddedConflict => ("embedded", true),
                MaterialStatus::Missing => ("missing", false),
            };
            assert_eq!(
                (name, conflict),
                (want.status.as_str(), want.conflict),
                "{at}: {id}"
            );
            let Ok(material) = design.material(id) else {
                assert_eq!(want.status, "missing", "{at}: {id} does not resolve");
                assert_eq!(label(id), want.name, "{at}: {id}");
                continue;
            };
            assert_eq!(material.name(), want.name, "{at}: {id}");
            for [lambda, n, k] in want.nk.as_deref().unwrap_or(&[]) {
                let lambda = lambda.as_f64().unwrap();
                let got = material.nk(lambda);
                // The recorded numbers are to 12 significant digits, so the rounding alone
                // is up to 5e-12 of the value.
                for (got, want, what) in [(got.n, n, "n"), (got.k, k, "k")] {
                    let want = want.as_f64().unwrap_or(f64::NAN);
                    if got.is_nan() && want.is_nan() {
                        continue;
                    }
                    let difference = (got - want).abs() / (1e-12 + want.abs());
                    worst = worst.max(difference);
                    assert!(
                        difference < 1e-11,
                        "{at}: {id} {what} at {lambda} nm: {got} against {want}"
                    );
                }
            }
        }
    }
    println!("  {cases} cases, {materials} materials, worst n and k difference {worst:.1e}");
    assert!(cases >= 30);
}
