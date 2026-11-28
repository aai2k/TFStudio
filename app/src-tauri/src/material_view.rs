//! A library material's n and k over its range, as the Materials window plots them.
//! These types cross into TypeScript: `npm run types` writes their definitions to
//! `app/src/backend/types/`.

use crate::error::AppError;
use serde::Serialize;
use tf_materials::{Catalogs, Library, Material};
use ts_rs::TS;

/// The span in nm plotted for a material that states no range, 0.3 to 2.5 µm as in the
/// JavaScript app's Material Editor.
const DEFAULT_RANGE_NM: [f64; 2] = [300.0, 2500.0];

/// Intervals between the plotted wavelengths, so 301 points, as the JavaScript chart.
const INTERVALS: usize = 300;

/// A k at or below this is left off the plot, and a material whose k never rises above
/// it has no k axis (the JavaScript chart's rule).
const K_FLOOR: f64 = 1e-10;

/// The prefix of an id of the built-in library, which the material list gives.
const BUILTIN_PREFIX: &str = "builtin:";

/// n and k of one material at each wavelength of its range.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MaterialCurves {
    /// The id the request named.
    pub id: String,
    /// First and last wavelength plotted, in nm: the range the material states, or
    /// 300 to 2500 nm when it states none.
    pub range_nm: [f64; 2],
    /// What the catalog says about the material and its source; may be empty.
    pub comment: String,
    pub wavelengths_nm: Vec<f64>,
    /// n, or none where the material has no real, positive index.
    pub n: Vec<Option<f64>>,
    /// k, or none where it is not above 1e-10.
    pub k: Vec<Option<f64>>,
    /// Some k rises above the floor, so the plot needs a k axis.
    pub has_k: bool,
}

/// A stated limit in µm as nm; a limit that is missing, zero or not a number is not stated.
fn stated_nm(limit_um: Option<f64>) -> Option<f64> {
    limit_um
        .filter(|um| um.is_finite() && *um != 0.0)
        .map(|um| um * 1000.0)
}

impl MaterialCurves {
    pub fn of(id: &str, material: &Material) -> MaterialCurves {
        let record = material.record();
        let low = stated_nm(record.lambda_min)
            .unwrap_or(DEFAULT_RANGE_NM[0])
            .max(1.0);
        let high = stated_nm(record.lambda_max)
            .unwrap_or(DEFAULT_RANGE_NM[1])
            .max(low + 1.0);
        let step = (high - low) / INTERVALS as f64;
        let wavelengths_nm: Vec<f64> = (0..=INTERVALS)
            .map(|i| if i == INTERVALS { high } else { low + i as f64 * step })
            .collect();
        let samples: Vec<_> = wavelengths_nm.iter().map(|&nm| material.nk(nm)).collect();
        let n: Vec<Option<f64>> = samples
            .iter()
            .map(|s| s.n.is_finite().then_some(s.n))
            .collect();
        let k: Vec<Option<f64>> = samples
            .iter()
            .map(|s| (s.k.is_finite() && s.k > K_FLOOR).then_some(s.k))
            .collect();
        MaterialCurves {
            id: id.to_string(),
            range_nm: [low, high],
            comment: record.comment.clone(),
            has_k: k.iter().any(Option::is_some),
            wavelengths_nm,
            n,
            k,
        }
    }

    /// The curves of a material of the built-in library, named by the id the material
    /// list gives (`builtin:SiO2`).
    pub fn of_library(id: &str) -> Result<MaterialCurves, AppError> {
        let name = id.strip_prefix(BUILTIN_PREFIX).unwrap_or(id);
        let material = Library::builtin()
            .get(name)
            .ok_or_else(|| AppError::UnknownMaterial { id: id.to_string() })?;
        Ok(MaterialCurves::of(id, material))
    }

    /// The curves of a material the list gives: one of the built-in library, or one of a
    /// catalog of this computer (`catalogId:materialId`).
    pub fn of_id(id: &str, catalogs: Option<&Catalogs>) -> Result<MaterialCurves, AppError> {
        let unknown = || AppError::UnknownMaterial { id: id.to_string() };
        match MaterialCurves::of_library(id) {
            Err(AppError::UnknownMaterial { .. }) => {}
            found => return found,
        }
        let material = catalogs.and_then(|c| c.material(id)).ok_or_else(unknown)?;
        Ok(MaterialCurves::of(id, &material))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_materials::{Catalog, MaterialRecord};

    fn lab_catalogs() -> Catalogs {
        let mut catalogs = Catalogs::new();
        catalogs.insert(
            Catalog::from_value(json!({
                "id": "user_lab", "name": "Lab", "source": "user",
                "materials": {
                    "Glass": { "id": "Glass", "name": "Lab glass", "formulaNum": 102,
                        "coefficients": [1.7], "lambdaMin": 0.4, "lambdaMax": 0.9,
                        "comment": "bought in 2024" },
                    "Broken": { "id": "Broken", "name": "No constants" }
                }
            }))
            .unwrap(),
        );
        catalogs
    }

    #[test]
    fn a_catalog_material_is_sampled_over_its_range_with_its_comment() {
        let catalogs = lab_catalogs();
        let curves = MaterialCurves::of_id("user_lab:Glass", Some(&catalogs)).unwrap();
        assert_eq!(curves.id, "user_lab:Glass");
        assert_eq!(curves.range_nm, [400.0, 900.0]);
        assert_eq!(curves.comment, "bought in 2024");
        assert!(curves.n.iter().all(|n| *n == Some(1.7)));
        assert!(!curves.has_k);
    }

    #[test]
    fn the_library_is_served_first_and_what_neither_holds_is_an_error() {
        let catalogs = lab_catalogs();
        assert_eq!(
            MaterialCurves::of_id("builtin:SiO2", Some(&catalogs)).unwrap(),
            MaterialCurves::of_library("builtin:SiO2").unwrap()
        );
        for id in ["user_lab:Broken", "user_lab:Gone", "other:Glass", "Glass"] {
            assert!(
                matches!(
                    MaterialCurves::of_id(id, Some(&catalogs)),
                    Err(AppError::UnknownMaterial { .. })
                ),
                "{id}"
            );
        }
        assert!(MaterialCurves::of_id("user_lab:Glass", None).is_err());
    }

    fn material(json: &str) -> Material {
        Material::from_record(serde_json::from_str::<MaterialRecord>(json).unwrap()).unwrap()
    }

    #[test]
    fn a_library_material_is_sampled_over_its_stated_range() {
        let curves = MaterialCurves::of_library("builtin:SiO2").unwrap();
        let record = Library::builtin().get("SiO2").unwrap().record().clone();
        assert_eq!(curves.wavelengths_nm.len(), 301);
        assert_eq!(curves.n.len(), 301);
        assert_eq!(curves.k.len(), 301);
        assert_eq!(curves.range_nm[0], record.lambda_min.unwrap() * 1000.0);
        assert_eq!(curves.range_nm[1], record.lambda_max.unwrap() * 1000.0);
        assert_eq!(curves.wavelengths_nm[0], curves.range_nm[0]);
        assert_eq!(curves.wavelengths_nm[300], curves.range_nm[1]);
        let nk = Library::builtin().get("SiO2").unwrap().nk(curves.wavelengths_nm[120]);
        assert_eq!(curves.n[120], Some(nk.n));
    }

    #[test]
    fn the_id_may_be_the_bare_name_and_an_unknown_one_is_an_error() {
        assert_eq!(MaterialCurves::of_library("BK7").unwrap().id, "BK7");
        for id in ["builtin:Custom", "user:Glass", ""] {
            assert!(
                matches!(MaterialCurves::of_library(id), Err(AppError::UnknownMaterial { .. })),
                "{id}"
            );
        }
    }

    #[test]
    fn a_metal_has_a_k_axis_and_a_clear_glass_does_not() {
        assert!(MaterialCurves::of_library("builtin:Au").unwrap().has_k);
        let air = MaterialCurves::of_library("builtin:Air").unwrap();
        assert!(!air.has_k);
        assert!(air.k.iter().all(Option::is_none));
        assert!(air.n.iter().all(|n| n.is_some()));
    }

    #[test]
    fn a_material_with_no_stated_range_is_plotted_from_300_to_2500_nm() {
        let curves = MaterialCurves::of("x", &material(r#"{"id":"x","formulaNum":102,"coefficients":[1.5]}"#));
        assert_eq!(curves.range_nm, [300.0, 2500.0]);
        assert_eq!(curves.n[0], Some(1.5));
    }

    #[test]
    fn a_wavelength_with_no_index_is_left_out_not_drawn_as_zero() {
        // This formula gives no real index at 500 nm and does at 2000 nm
        // (`no_index_is_nan_and_an_error_where_one_is_needed` in tf-materials).
        let m = material(r#"{"id":"s","formulaNum":2,"coefficients":[4.0,1.0]}"#);
        let curves = MaterialCurves::of("s", &m);
        let index: Vec<f64> = curves.wavelengths_nm.iter().map(|&nm| m.nk(nm).n).collect();
        assert!(index.iter().any(|n| n.is_nan()), "some wavelengths have no index");
        assert!(index.iter().any(|n| n.is_finite()), "and some have one");
        for (given, plotted) in index.iter().zip(&curves.n) {
            assert_eq!(plotted.is_none(), given.is_nan());
        }
    }

    #[test]
    fn a_range_that_runs_backwards_is_given_a_nanometre_of_width() {
        let m = material(
            r#"{"id":"b","formulaNum":102,"coefficients":[1.5],"lambdaMin":0.8,"lambdaMax":0.5}"#,
        );
        let curves = MaterialCurves::of("b", &m);
        assert_eq!(curves.range_nm, [800.0, 801.0]);
    }
}
