//! Stress in one film, and the forces a stack of them carries.
//!
//! Everything here is SI: stress in Pa, thickness in m, temperature in degrees C, expansion per K.
//! The material record states GPa and MPa because those are the units a datasheet prints, so the
//! readers at the top of this file are the one place the two meet.
//!
//! Sign convention: tensile stress is positive throughout, as in every paper cited here. A film
//! that wants to be larger than the substrate it is stuck to is in compression.
//!
//! The temperature bookkeeping follows the Essential Macleod manual, pp. 231 to 234. A film
//! condenses strain free at its own deposition temperature, then takes the substrate's temperature
//! without changing its lateral size, which is the intrinsic strain; the reference stress is that
//! stress for a film deposited at the reference temperature. From there to the evaluation
//! temperature the film follows the substrate and the expansion mismatch adds to the strain:
//!
//! ```text
//! s = s_ref + E' [ a_f (T_ref - T_dep) + (a_s - a_f) (T - T_dep) ],   E' = E / (1 - nu)
//! ```
//!
//! so `s = s_ref` when the three temperatures are equal, and the last term is Suhir 2000
//! Eq. (28) with his `dt = T_dep - T`, the same quantity Klein 2001 writes as Eq. (2) and (3).
//!
//! Sources: E. Suhir, J. Appl. Phys. 88, 2363 (2000); C. A. Klein, Opt. Eng. 40, 1115 (2001).

use serde_json::Value;
use tf_materials::Material;

const GPA: f64 = 1e9;
const MPA: f64 = 1e6;

/// The names the material editor keeps the constants of the full stress expression under.
pub const STRESS_FIELDS: [&str; 5] = [
    "youngsModulusGPa",
    "poissonsRatio",
    "linearExpansionPerK",
    "intrinsicStressMPa",
    "referenceTemperatureC",
];

/// The thermo-mechanical constants a material states, each one independently optional.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mechanical {
    pub youngs_modulus_gpa: Option<f64>,
    pub poissons_ratio: Option<f64>,
    pub linear_expansion_per_k: Option<f64>,
    pub intrinsic_stress_mpa: Option<f64>,
    pub reference_temperature_c: Option<f64>,
    pub surface_energy_jm2: Option<f64>,
}

impl Mechanical {
    /// The constants of a material's `mechanical` block; a field that is not a finite number is
    /// not stated.
    pub fn of(material: Option<&Material>) -> Mechanical {
        let block = material.and_then(|m| m.record().mechanical.as_ref());
        let field = |name: &str| {
            block
                .and_then(|b| b.get(name))
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite())
        };
        Mechanical {
            youngs_modulus_gpa: field("youngsModulusGPa"),
            poissons_ratio: field("poissonsRatio"),
            linear_expansion_per_k: field("linearExpansionPerK"),
            intrinsic_stress_mpa: field("intrinsicStressMPa"),
            reference_temperature_c: field("referenceTemperatureC"),
            surface_energy_jm2: field("surfaceEnergyJm2"),
        }
    }

    /// Young's modulus in Pa, or none where the material does not state one.
    pub fn youngs_modulus_pa(&self) -> Option<f64> {
        self.youngs_modulus_gpa.map(|e| e * GPA)
    }

    /// Biaxial modulus `E / (1 - nu)` in Pa, the stiffness a film stretched equally in both
    /// directions in its own plane shows, or none where either constant is missing.
    pub fn biaxial_modulus_pa(&self) -> Option<f64> {
        Some(self.youngs_modulus_pa()? / (1.0 - self.poissons_ratio?))
    }

    /// The constants the full stress needs that this material does not state, by the names of
    /// [`STRESS_FIELDS`].
    pub fn missing_stress_fields(&self) -> Vec<&'static str> {
        let stated = [
            self.youngs_modulus_gpa,
            self.poissons_ratio,
            self.linear_expansion_per_k,
            self.intrinsic_stress_mpa,
            self.reference_temperature_c,
        ];
        STRESS_FIELDS
            .iter()
            .zip(stated)
            .filter(|(_, v)| v.is_none())
            .map(|(name, _)| *name)
            .collect()
    }
}

/// The temperatures a stress evaluation runs at.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Run {
    pub temperature_c: f64,
    pub deposition_temperature_c: f64,
    // The substrate's linear expansion coefficient, 1/K, where it states one.
    pub substrate_expansion_per_k: Option<f64>,
}

/// Both temperatures of a run default to this when the design states one and not the other.
pub const DEFAULT_TEMPERATURE_C: f64 = 20.0;

/// The run of a design with a `stress` block, or none when the design states no block, in which
/// case a film carries its intrinsic stress and nothing thermal.
pub fn stress_run(stress: Option<&Value>, substrate: &Mechanical) -> Option<Run> {
    let block = stress.filter(|s| !s.is_null() && s.as_bool() != Some(false))?;
    let number = |name: &str| {
        block
            .get(name)
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite())
    };
    Some(Run {
        temperature_c: number("temperatureC").unwrap_or(DEFAULT_TEMPERATURE_C),
        deposition_temperature_c: number("depositionTemperatureC").unwrap_or(DEFAULT_TEMPERATURE_C),
        substrate_expansion_per_k: substrate.linear_expansion_per_k,
    })
}

/// Biaxial stress in a film, Pa, tensile positive, or none where the material states nothing to
/// build one from.
///
/// What each part needs: the intrinsic stress alone needs `intrinsicStressMPa`; the deposition
/// correction the elastic constants, the film's expansion and the run's deposition temperature; the
/// expansion mismatch also the substrate's expansion and the evaluation temperature. A material
/// that states no reference temperature is read as one whose stress was measured at the
/// deposition temperature of this run, which is what a reference stress with no temperature beside
/// it means.
pub fn film_stress_pa(mechanical: &Mechanical, run: Option<&Run>) -> Option<f64> {
    let intrinsic = mechanical.intrinsic_stress_mpa.map(|s| s * MPA);
    let (Some(biaxial), Some(expansion), Some(run)) = (
        mechanical.biaxial_modulus_pa(),
        mechanical.linear_expansion_per_k,
        run,
    ) else {
        return intrinsic;
    };
    let deposition = run.deposition_temperature_c;
    let reference = mechanical.reference_temperature_c.unwrap_or(deposition);
    let mut stress = intrinsic.unwrap_or(0.0) + biaxial * expansion * (reference - deposition);
    if let Some(substrate_expansion) = run.substrate_expansion_per_k {
        stress += biaxial * (substrate_expansion - expansion) * (run.temperature_c - deposition);
    }
    Some(stress)
}

/// Stress in one layer, Pa, for the force sum. A material that states no intrinsic stress
/// contributes nothing: the thermal terms are a correction to a measured stress, and on their own
/// they would put a force on the substrate from a film nobody measured.
pub fn layer_stress_pa(mechanical: &Mechanical, run: Option<&Run>) -> f64 {
    if mechanical.intrinsic_stress_mpa.is_none() {
        return 0.0;
    }
    film_stress_pa(mechanical, run)
        .filter(|s| s.is_finite())
        .unwrap_or(0.0)
}

/// One film of a coating, numbered from the substrate outwards.
#[derive(Clone, Debug)]
pub struct Film {
    pub stress_pa: f64,
    pub thickness_m: f64,
}

/// The force carried across the interface below each film, the sum over the films outside it
/// (Klein 2001 Eq. 21, 22). Entry 0 is the substrate interface and carries the whole film force;
/// the outermost entry carries its own film alone.
pub fn interface_forces_nm(films: &[Film]) -> Vec<f64> {
    let mut forces = vec![0.0; films.len()];
    let mut outward = 0.0;
    for i in (0..films.len()).rev() {
        outward += films[i].stress_pa * films[i].thickness_m;
        forces[i] = outward;
    }
    forces
}

/// The sign each face's force enters the net force with, from the thicknesses in nm of the layers
/// counted on each face. With coatings on both faces the front is the reference: the back coating
/// bends the substrate the other way, so the net force is `F_front - F_back`. When the back is the
/// only face coated, the back is the reference, so a coating reads the same on the back alone as
/// on the front alone.
pub fn force_signs(front_nm: &[f64], back_nm: &[f64]) -> (f64, f64) {
    let coated = |d: &[f64]| d.iter().any(|&d| d > 0.0);
    if !coated(front_nm) && coated(back_nm) {
        (-1.0, 1.0)
    } else {
        (1.0, -1.0)
    }
}
