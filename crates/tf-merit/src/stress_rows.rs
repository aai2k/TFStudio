use tf_design::{Design, DesignError, Layer};
use tf_materials::Material;
use tf_stress::counted_sides;
use tf_stress::film::{Mechanical, Run, force_signs, layer_stress_pa, stress_run};

const NM: f64 = 1e-9;

/// Signed STR force per unit width, using the face convention of the stress analysis.
/// Each layer contributes stress times thickness (Klein 2001, Eq. 14).
#[derive(Clone)]
pub(crate) struct StressRow {
    stress_pa: Vec<f64>,
    front_count: usize,
    fixed_front: FixedFace,
    fixed_back: FixedFace,
    symmetric: bool,
}

#[derive(Clone, Default)]
struct FixedFace {
    thicknesses_nm: Vec<f64>,
    force_nm: f64,
}

impl FixedFace {
    fn new(design: &Design, layers: &[Layer], run: Option<&Run>) -> Result<Self, DesignError> {
        let mut face = Self::default();
        for layer in layers {
            let material = design.material(layer.material.as_deref().unwrap_or(""))?;
            let thickness_nm = layer.thickness_nm();
            face.thicknesses_nm.push(thickness_nm);
            face.force_nm += stress_pa(&material, run) * (thickness_nm * NM);
        }
        Ok(face)
    }

    fn thicknesses<'a>(&'a self, variables: &'a [f64]) -> &'a [f64] {
        if self.thicknesses_nm.is_empty() {
            variables
        } else {
            &self.thicknesses_nm
        }
    }
}

fn stress_pa(material: &Material, run: Option<&Run>) -> f64 {
    layer_stress_pa(&Mechanical::of(Some(material)), run)
}

impl StressRow {
    /// The material and thickness vectors follow the context's acted-on layer order.
    /// A counted face outside that order contributes a constant force.
    pub(crate) fn new(
        design: &Design,
        variable_materials: &[&Material],
        front_layer_count: usize,
        full_system: bool,
    ) -> Result<Self, DesignError> {
        let mode = design.surface_mode();
        let sides = counted_sides(mode, if full_system { "total" } else { "front" });
        let substrate = design.material(&design.substrate.material)?;
        let run = stress_run(
            design.other.get("stress"),
            &Mechanical::of(Some(&substrate)),
        );
        let run = run.as_ref();
        let fixed_front = if sides.front && mode == "back_only" {
            FixedFace::new(design, &design.front_layers, run)?
        } else {
            FixedFace::default()
        };
        let fixed_back = if sides.back
            && mode != "both_independent"
            && mode != "back_only"
            && mode != "symmetric"
        {
            FixedFace::new(design, &design.back_layers, run)?
        } else {
            FixedFace::default()
        };
        Ok(Self {
            stress_pa: variable_materials
                .iter()
                .map(|material| stress_pa(material, run))
                .collect(),
            front_count: if mode == "back_only" {
                0
            } else {
                front_layer_count
            },
            fixed_front,
            fixed_back,
            symmetric: mode == "symmetric",
        })
    }

    /// Signed bending force per unit width in N/m.
    pub(crate) fn value(&self, thicknesses_nm: &[f64]) -> f64 {
        self.value_and_signs(thicknesses_nm).0
    }

    /// Force in N/m and derivatives in N/m per nm, one per supplied thickness variable.
    pub(crate) fn value_and_slopes(&self, thicknesses_nm: &[f64]) -> (f64, Vec<f64>) {
        let (value, (front_sign, back_sign)) = self.value_and_signs(thicknesses_nm);
        let (front_pa, back_pa) = self.stress_pa.split_at(self.front_count);
        let slopes = front_pa
            .iter()
            .map(|stress| front_sign * stress * NM)
            .chain(back_pa.iter().map(|stress| back_sign * stress * NM))
            .collect();
        (value, slopes)
    }

    fn value_and_signs(&self, thicknesses_nm: &[f64]) -> (f64, (f64, f64)) {
        if self.symmetric {
            // Every front layer and its mirror carry the same force on opposite faces.
            return (0.0, (0.0, 0.0));
        }
        let (front_nm, back_nm) = thicknesses_nm.split_at(self.front_count);
        let (front_sign, back_sign) = force_signs(
            self.fixed_front.thicknesses(front_nm),
            self.fixed_back.thicknesses(back_nm),
        );
        let (front_pa, back_pa) = self.stress_pa.split_at(self.front_count);
        let force = |stresses: &[f64], thicknesses: &[f64]| {
            stresses
                .iter()
                .zip(thicknesses)
                .map(|(stress, thickness)| stress * (thickness * NM))
                .sum::<f64>()
        };
        let front = self.fixed_front.force_nm + force(front_pa, front_nm);
        let back = self.fixed_back.force_nm + force(back_pa, back_nm);
        (
            front_sign * front + back_sign * back,
            (front_sign, back_sign),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use serde_json::Value;

    #[derive(Deserialize)]
    struct Recorded {
        cases: Vec<Case>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        name: String,
        eval_mode: String,
        design: Design,
        expected: Value,
    }

    fn recorded() -> Recorded {
        serde_json::from_str(include_str!("../../tf-stress/tests/data/stress.json")).unwrap()
    }

    fn row(design: &Design, full_system: bool) -> (StressRow, Vec<f64>) {
        let layers: Vec<_> = match design.surface_mode() {
            "both_independent" => design
                .front_layers
                .iter()
                .chain(&design.back_layers)
                .collect(),
            "back_only" => design.back_layers.iter().collect(),
            _ => design.front_layers.iter().collect(),
        };
        let materials: Vec<_> = layers
            .iter()
            .map(|layer| {
                design
                    .material(layer.material.as_deref().unwrap_or(""))
                    .unwrap()
            })
            .collect();
        let materials: Vec<_> = materials.iter().map(|material| material.as_ref()).collect();
        let row =
            StressRow::new(design, &materials, design.front_layers.len(), full_system).unwrap();
        (
            row,
            layers.iter().map(|layer| layer.thickness_nm()).collect(),
        )
    }

    #[test]
    fn matches_legacy_stress_force_and_finite_differences() {
        for case in recorded().cases {
            let (row, mut thicknesses) = row(&case.design, case.eval_mode == "total");
            let (value, slopes) = row.value_and_slopes(&thicknesses);
            let expected = case.expected["whole"]["forceNm"].as_f64().unwrap();
            assert!((value - expected).abs() < 1e-9, "{}", case.name);
            assert_eq!(value, row.value(&thicknesses));
            assert_eq!(slopes.len(), thicknesses.len());
            if case.design.surface_mode() == "symmetric" {
                assert_eq!(value, 0.0);
                assert!(slopes.iter().all(|&slope| slope == 0.0));
            }
            for (i, &slope) in slopes.iter().enumerate() {
                let thickness = thicknesses[i];
                if thickness <= 0.0 {
                    continue;
                }
                let step = 0.01_f64.min(thickness / 2.0);
                thicknesses[i] = thickness + step;
                let upper = row.value(&thicknesses);
                thicknesses[i] = thickness - step;
                let lower = row.value(&thicknesses);
                thicknesses[i] = thickness;
                let finite_difference = (upper - lower) / (2.0 * step);
                assert!(
                    (slope - finite_difference).abs() < 1e-8,
                    "{} layer {i}",
                    case.name
                );
            }
        }
    }

    #[test]
    fn a_bare_front_uses_the_fixed_back_as_force_reference() {
        let mut design = recorded()
            .cases
            .into_iter()
            .find(|case| case.name == "no stress block")
            .unwrap()
            .design;
        design.front_layers.truncate(1);
        design.back_layers = design.front_layers.clone();
        let (row, _) = row(&design, true);
        let (bare, bare_slope) = row.value_and_slopes(&[0.0]);
        let (coated, coated_slope) = row.value_and_slopes(&[1.0]);
        assert!((bare + 90.0).abs() < 1e-12);
        assert!((coated - 89.7).abs() < 1e-12);
        assert!((bare_slope[0] - 0.3).abs() < 1e-12);
        assert!((coated_slope[0] + 0.3).abs() < 1e-12);
    }
}
