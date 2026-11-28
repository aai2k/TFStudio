//! The validity range of a material's optical constants, and which materials fail
//! to cover a wavelength range.
//!
//! Outside its tabulated range a table holds its end value, and a formula is
//! extrapolated past its validity range with no check at all. Both return a
//! plausible number, so nothing on screen distinguishes measured data from an
//! extrapolation of it. These functions say where the data ends.
//!
//! Only a declared range raises a warning. A catalog reader falls back to a
//! placeholder span when a file states no range, and warning on that would fire for
//! materials whose real range nobody knows, which teaches the user to ignore the
//! warning. The cost is that this under-reports: the absence of a warning is not a
//! guarantee of coverage.
//!
//! All ranges are `[from, to]` in nm.

use crate::material::Material;

/// Half a picometre, far below any wavelength step the UI accepts, so a range that
/// touches a material limit exactly is not reported as exceeding it.
const EDGE_TOLERANCE_NM: f64 = 5e-4;

impl Material {
    /// The range the material states, in nm, if it states one. A range counts when
    /// the record declares it or holds a table, whose extent is a declaration by
    /// construction: there is no data beyond the last row to extrapolate from.
    fn declared_range_nm(&self) -> Option<[f64; 2]> {
        let record = self.record();
        let declares = record.range_declared || !record.tab_data.is_empty();
        let low = record.lambda_min? * 1000.0;
        let high = record.lambda_max? * 1000.0;
        (declares && low.is_finite() && high.is_finite()).then_some([low, high])
    }

    /// The range over which the material's optical constants can be evaluated, or
    /// `None` when it declares no range and one must not be invented for it.
    ///
    /// A stated range and the tables behind it can disagree, and the difference is
    /// what a reader loses without notice: where a table stops short, the point
    /// evaluators refuse that wavelength while the stated range says it is covered.
    /// So the range is the stated one, if there is one, intersected with the extent
    /// of every table. A table extent is itself a declaration: a k table beside a
    /// formula stops the material dead whether or not the file it came from stated
    /// a range. BK7 states the 300 to 2500 nm validity of its Sellmeier n while the
    /// k table derived from its internal transmittance starts at 310 nm, so its
    /// range is 310 to 2500 nm.
    ///
    /// Where nothing overlaps (a k table entered in the wrong unit, or one row of
    /// it) the first pair that is a range at all is returned: the material that
    /// covers least is the one the reader most needs named.
    pub fn range_nm(&self) -> Option<[f64; 2]> {
        let mut bounds: Vec<[f64; 2]> = Vec::new();
        bounds.extend(self.declared_range_nm());
        bounds.extend(self.table_extents_nm());
        if bounds.is_empty() {
            return None;
        }
        let from = bounds
            .iter()
            .map(|b| b[0])
            .fold(f64::NEG_INFINITY, f64::max);
        let to = bounds.iter().map(|b| b[1]).fold(f64::INFINITY, f64::min);
        if to > from {
            return Some([from, to]);
        }
        bounds.into_iter().find(|b| b[1] > b[0])
    }
}

/// Whether `evaluated` reaches outside `range`, edges excluded.
pub fn range_exceeds(range: [f64; 2], evaluated: [f64; 2]) -> bool {
    evaluated[0] < range[0] - EDGE_TOLERANCE_NM || evaluated[1] > range[1] + EDGE_TOLERANCE_NM
}

/// A range in either order, or `None` if either end is not finite.
fn normalized(evaluated: [f64; 2]) -> Option<[f64; 2]> {
    let [a, b] = evaluated;
    (a.is_finite() && b.is_finite()).then(|| [a.min(b), a.max(b)])
}

/// A material whose range an evaluated span reaches outside of.
#[derive(Clone, Debug, PartialEq)]
pub struct Offender {
    pub id: String,
    /// The material's name, or its id when it has none.
    pub name: String,
    pub range_nm: [f64; 2],
    /// Whether its index is a table, constant past the table's ends and so adding
    /// no dispersion there. A formula carries on, extrapolated.
    pub held_flat: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RangeCoverage {
    pub offenders: Vec<Offender>,
    /// The span every declared material covers: the range over which no value is
    /// clamped or extrapolated.
    pub covered: Option<[f64; 2]>,
}

/// Which of `materials`, given as `(id, material)`, do not cover `evaluated`. A
/// material listed twice is checked once, and an entry with an empty id has
/// nothing to check.
pub fn materials_range_coverage(
    materials: &[(&str, &Material)],
    evaluated: [f64; 2],
) -> RangeCoverage {
    let Some(span) = normalized(evaluated) else {
        return RangeCoverage {
            offenders: Vec::new(),
            covered: None,
        };
    };
    let mut offenders = Vec::new();
    let mut seen: Vec<&str> = Vec::new();
    let mut low = f64::NEG_INFINITY;
    let mut high = f64::INFINITY;
    for &(id, material) in materials {
        if id.is_empty() || seen.contains(&id) {
            continue;
        }
        seen.push(id);
        let Some(range_nm) = material.range_nm() else {
            continue;
        };
        low = low.max(range_nm[0]);
        high = high.min(range_nm[1]);
        if range_exceeds(range_nm, span) {
            let name = if material.name().is_empty() {
                id
            } else {
                material.name()
            };
            offenders.push(Offender {
                id: id.to_string(),
                name: name.to_string(),
                range_nm,
                held_flat: material.index_held_flat(),
            });
        }
    }
    let covered = (low.is_finite() && high.is_finite() && high > low).then_some([low, high]);
    RangeCoverage { offenders, covered }
}

/// The largest evaluated range free of clamped or extrapolated values: the
/// evaluated span clipped to `covered`, or `covered` itself when the two do not
/// overlap. Bounds are rounded inward onto 0.1 nm, so applying the result never
/// re-raises the warning it fixes. `None` when no such range exists.
pub fn clamp_to_covered(covered: Option<[f64; 2]>, evaluated: [f64; 2]) -> Option<[f64; 2]> {
    let span = normalized(evaluated)?;
    let covered = covered?;
    let mut low = span[0].max(covered[0]);
    let mut high = span[1].min(covered[1]);
    if high <= low {
        [low, high] = covered;
    }
    low = (low * 10.0 - 1e-6).ceil() / 10.0;
    high = (high * 10.0 + 1e-6).floor() / 10.0;
    (high > low).then_some([low, high])
}

/// The nearest wavelength to `lambda_nm` that every material has data for: the
/// single-wavelength counterpart of [`clamp_to_covered`], for a window evaluating
/// at one wavelength, which has no range to narrow. Rounded inward onto 0.1 nm for
/// the same reason. `None` when there is nothing to clamp to, or when the
/// wavelength is already covered.
pub fn clamp_lambda_to_covered(covered: Option<[f64; 2]>, lambda_nm: f64) -> Option<f64> {
    let covered = covered?;
    if !lambda_nm.is_finite() {
        return None;
    }
    let low = (covered[0] * 10.0 - 1e-6).ceil() / 10.0;
    let high = (covered[1] * 10.0 + 1e-6).floor() / 10.0;
    if high < low {
        return None;
    }
    let clamped = lambda_nm.max(low).min(high);
    (clamped != lambda_nm).then_some(clamped)
}

/// A contiguous part of an evaluated range that at least one material does not
/// cover, with the names of every material short there.
#[derive(Clone, Debug, PartialEq)]
pub struct UncoveredRegion {
    pub from_nm: f64,
    pub to_nm: f64,
    pub materials: Vec<String>,
}

/// The parts of `evaluated` that at least one of `materials` does not cover, in a
/// shape a spectral plot can draw as bands, ascending. Parts contributed by
/// different materials are merged where they overlap or touch. Only declared
/// ranges count, so a band is never drawn from a placeholder span.
pub fn uncovered_material_regions(
    materials: &[(&str, &Material)],
    evaluated: [f64; 2],
) -> Vec<UncoveredRegion> {
    let Some(span) = normalized(evaluated) else {
        return Vec::new();
    };
    let coverage = materials_range_coverage(materials, evaluated);

    struct Part {
        from_nm: f64,
        to_nm: f64,
        name: String,
    }
    let mut parts: Vec<Part> = Vec::new();
    for Offender { name, range_nm, .. } in coverage.offenders {
        if span[0] < range_nm[0] - EDGE_TOLERANCE_NM {
            parts.push(Part {
                from_nm: span[0],
                to_nm: range_nm[0].min(span[1]),
                name: name.clone(),
            });
        }
        if span[1] > range_nm[1] + EDGE_TOLERANCE_NM {
            parts.push(Part {
                from_nm: range_nm[1].max(span[0]),
                to_nm: span[1],
                name,
            });
        }
    }
    parts.sort_by(|a, b| a.from_nm.total_cmp(&b.from_nm));

    let mut regions: Vec<UncoveredRegion> = Vec::new();
    for part in parts {
        match regions.last_mut() {
            Some(last) if part.from_nm <= last.to_nm + EDGE_TOLERANCE_NM => {
                last.to_nm = last.to_nm.max(part.to_nm);
                if !last.materials.contains(&part.name) {
                    last.materials.push(part.name);
                }
            }
            _ => regions.push(UncoveredRegion {
                from_nm: part.from_nm,
                to_nm: part.to_nm,
                materials: vec![part.name],
            }),
        }
    }
    regions
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::MaterialRecord;

    fn material(json: &str) -> Material {
        Material::from_record(serde_json::from_str::<MaterialRecord>(json).unwrap()).unwrap()
    }

    /// n = 1.5 at every wavelength: a one-term Cauchy series.
    fn constant(extra: &str) -> Material {
        material(&format!(
            r#"{{"id":"x","name":"x","formulaNum":102,"coefficients":[1.5]{extra}}}"#
        ))
    }

    #[test]
    fn a_declared_range_converts_from_micrometres() {
        let m = constant(r#","lambdaMin":0.21,"lambdaMax":6.7,"rangeDeclared":true"#);
        let [from, to] = m.range_nm().unwrap();
        assert!((from - 210.0).abs() < 1e-9 && (to - 6700.0).abs() < 1e-9);
    }

    #[test]
    fn a_placeholder_range_is_not_a_declaration() {
        assert_eq!(
            constant(r#","lambdaMin":0.3,"lambdaMax":2.5,"rangeDeclared":false"#).range_nm(),
            None
        );
        assert_eq!(
            constant(r#","lambdaMin":0.3,"lambdaMax":2.5"#).range_nm(),
            None
        );
    }

    #[test]
    fn an_inverted_or_empty_range_is_rejected() {
        assert_eq!(
            constant(r#","lambdaMin":2,"lambdaMax":1,"rangeDeclared":true"#).range_nm(),
            None
        );
        assert_eq!(
            constant(r#","lambdaMin":1,"lambdaMax":1,"rangeDeclared":true"#).range_nm(),
            None
        );
    }

    #[test]
    fn a_table_declares_its_own_extent() {
        let m = material(r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0],[600,1.6,0]]}"#);
        assert_eq!(m.range_nm(), Some([400.0, 600.0]));
    }

    #[test]
    fn the_range_is_the_stated_one_cut_by_the_k_table() {
        let m = material(
            r#"{"id":"b","formulaNum":102,"coefficients":[1.5],"lambdaMin":0.3,"lambdaMax":2.5,"rangeDeclared":true,
                "kTable":[{"lam_um":0.31,"k":1e-6},{"lam_um":2.5,"k":1e-8}]}"#,
        );
        let [from, to] = m.range_nm().unwrap();
        assert!((from - 310.0).abs() < 1e-9 && (to - 2500.0).abs() < 1e-9);
    }

    #[test]
    fn a_k_table_alone_gives_a_range() {
        let m = material(
            r#"{"id":"k","formulaNum":102,"coefficients":[1.5],"kTable":[{"lam_um":0.4,"k":1e-7},{"lam_um":0.9,"k":2e-7}]}"#,
        );
        let [from, to] = m.range_nm().unwrap();
        assert!((from - 400.0).abs() < 1e-9 && (to - 900.0).abs() < 1e-9);
    }

    #[test]
    fn disjoint_bounds_still_report_the_first_that_is_a_range() {
        let m = material(
            r#"{"id":"w","formulaNum":102,"coefficients":[1.5],"lambdaMin":0.4,"lambdaMax":0.8,"rangeDeclared":true,
                "kTable":[{"lam_um":1.0,"k":1e-7},{"lam_um":2.0,"k":2e-7}]}"#,
        );
        let [from, to] = m.range_nm().unwrap();
        assert!((from - 400.0).abs() < 1e-9 && (to - 800.0).abs() < 1e-9);
    }

    #[test]
    fn touching_the_limits_does_not_exceed() {
        let band = [400.0, 800.0];
        assert!(range_exceeds(band, [399.0, 800.0]));
        assert!(range_exceeds(band, [400.0, 801.0]));
        assert!(!range_exceeds(band, [400.0, 800.0]));
        assert!(!range_exceeds(band, [450.0, 700.0]));
        assert!(!range_exceeds(band, [400.0 - 1e-9, 800.0 + 1e-9]));
    }

    #[test]
    fn a_table_is_held_flat_and_a_formula_is_not() {
        let table = material(r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0],[600,1.6,0]]}"#);
        let formula = constant(r#","lambdaMin":0.4,"lambdaMax":0.6,"rangeDeclared":true"#);
        let coverage = materials_range_coverage(&[("t", &table), ("f", &formula)], [300.0, 900.0]);
        let flat = |id: &str| {
            coverage
                .offenders
                .iter()
                .find(|o| o.id == id)
                .unwrap()
                .held_flat
        };
        assert!(flat("t"));
        assert!(!flat("f"));
        assert_eq!(coverage.covered, Some([400.0, 600.0]));
    }

    #[test]
    fn coverage_skips_an_empty_id_and_a_repeated_one() {
        let narrow = constant(r#","lambdaMin":0.4,"lambdaMax":0.7,"rangeDeclared":true"#);
        let wide = constant(r#","lambdaMin":0.1,"lambdaMax":9,"rangeDeclared":true"#);
        let coverage =
            materials_range_coverage(&[("a", &narrow), ("a", &wide), ("", &wide)], [300.0, 900.0]);
        assert_eq!(coverage.offenders.len(), 1);
        assert_eq!(coverage.covered, Some([400.0, 700.0]));
        let reversed = materials_range_coverage(&[("a", &narrow)], [900.0, 300.0]);
        assert_eq!(reversed, coverage_of_one(&narrow));
    }

    fn coverage_of_one(material: &Material) -> RangeCoverage {
        materials_range_coverage(&[("a", material)], [300.0, 900.0])
    }

    #[test]
    fn regions_are_the_parts_outside_each_range() {
        let narrow = constant(r#","lambdaMin":0.4,"lambdaMax":0.7,"rangeDeclared":true"#);
        let regions = uncovered_material_regions(&[("n", &narrow)], [300.0, 900.0]);
        assert_eq!(
            regions,
            vec![
                UncoveredRegion {
                    from_nm: 300.0,
                    to_nm: 400.0,
                    materials: vec!["x".into()]
                },
                UncoveredRegion {
                    from_nm: 700.0,
                    to_nm: 900.0,
                    materials: vec!["x".into()]
                },
            ]
        );
        assert!(uncovered_material_regions(&[("n", &narrow)], [450.0, 650.0]).is_empty());
        assert!(uncovered_material_regions(&[], [300.0, 900.0]).is_empty());
    }

    #[test]
    fn clamping_rounds_inward_onto_a_tenth_of_a_nanometre() {
        assert_eq!(clamp_to_covered(None, [400.0, 800.0]), None);
        assert_eq!(
            clamp_to_covered(Some([370.1, 826.6]), [360.0, 1000.0]),
            Some([370.1, 826.6])
        );
        assert_eq!(
            clamp_to_covered(Some([370.1, 826.6]), [400.0, 1000.0]),
            Some([400.0, 826.6])
        );
        // No overlap: the covered span itself.
        assert_eq!(
            clamp_to_covered(Some([2000.0, 12000.0]), [400.0, 700.0]),
            Some([2000.0, 12000.0])
        );
        assert_eq!(
            clamp_to_covered(Some([370.14, 826.57]), [300.0, 900.0]),
            Some([370.2, 826.5])
        );
        assert_eq!(
            clamp_to_covered(Some([500.04, 500.06]), [300.0, 900.0]),
            None
        );
    }

    #[test]
    fn a_wavelength_moves_to_the_nearest_covered_one() {
        let covered = Some([300.0, 2480.0]);
        assert_eq!(clamp_lambda_to_covered(covered, 2600.0), Some(2480.0));
        assert_eq!(clamp_lambda_to_covered(covered, 250.0), Some(300.0));
        assert_eq!(clamp_lambda_to_covered(covered, 1000.0), None);
        assert_eq!(clamp_lambda_to_covered(None, 2600.0), None);
        assert_eq!(clamp_lambda_to_covered(covered, f64::NAN), None);
        assert_eq!(
            clamp_lambda_to_covered(Some([300.04, 2480.06]), 250.0),
            Some(300.1)
        );
    }
}
