//! The stress state of a finished design on its substrate: what each film carries, and what the
//! stack as a whole does to the part.
//!
//! Every missing constant is named. A constant the material does not state leaves the quantities
//! that need it none, and `missing` names the material and the fields, so a blank row always has a
//! reason attached to it. A film's stress is read as the force reads it ([`layer_stress_pa`]): a
//! material that states no intrinsic stress counts as carrying none in the force, though its own
//! stress and energies are none, and with temperatures set the stress leaves out each thermal term
//! that needs a missing constant.
//!
//! The per-film quantities belong to one coating and the bending belongs to the part. Strain
//! energy, the delamination factor and the edge shear are computed per side against that side's own
//! stack; the curvature comes from the net force, `F_front - F_back`, because the two coatings bend
//! the substrate against each other. A coating on one face alone is referred to that face, so the
//! force, the radius and the deflection read the same on the back as on the front.
//!
//! Which coatings count follows the design's evaluation mode: the active side alone when the other
//! is ignored, both otherwise.

use crate::bending::{
    ElasticFilm, Plate, centre_deflection_m, curvature_per_m, edge_shear_pa, radius_m,
    shear_parameter_per_m,
};
use crate::energy::{EnergyFilm, cracking_parameter, delamination_factors, strain_energy_jm2};
use crate::film::{
    Film, Mechanical, Run, force_signs, interface_forces_nm, layer_stress_pa, stress_run,
};
use serde::Serialize;
use serde_json::Value;
use tf_design::{Design, DesignError, Layer};
use tf_materials::Material;

const NM: f64 = 1e-9;
const UM: f64 = 1e-6;
const MM: f64 = 1e-3;
const MPA: f64 = 1e6;

/// The constants a substrate is asked for.
const SUBSTRATE_FIELDS: [&str; 4] = [
    "youngsModulusGPa",
    "poissonsRatio",
    "linearExpansionPerK",
    "surfaceEnergyJm2",
];

/// Which coatings count, from the surface mode and whether the whole part is evaluated.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Sides {
    pub front: bool,
    pub back: bool,
}

/// The analysis result shared with the Stress window.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export))]
struct StressView {
    run: Option<Run>,
    substrate: StressSubstrate,
    sides: Sides,
    both_sides: bool,
    rows: Vec<StressFilm>,
    whole: StressWhole,
    missing: Vec<StressMissingConstants>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
struct StressSubstrate {
    material_id: String,
    material_name: String,
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    thickness_m: f64,
    radius_m: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
struct StressFilm {
    #[cfg_attr(feature = "ts", ts(type = "\"front\" | \"back\""))]
    side: &'static str,
    layer_number: usize,
    material_id: Option<String>,
    material_name: String,
    // serde_json renders non-finite floating-point results as null.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    thickness_nm: f64,
    #[serde(rename = "stressMPa")]
    stress_mpa: Option<f64>,
    strain_energy: Option<f64>,
    delamination: Option<f64>,
    #[serde(rename = "shearMPa")]
    shear_mpa: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
struct StressWhole {
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    force_nm: f64,
    radius_m: Option<f64>,
    deflection_um: Option<f64>,
    strain_energy: Option<f64>,
    cracking: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
struct StressMissingConstants {
    material_id: Option<String>,
    name: String,
    fields: Vec<&'static str>,
}

/// The coatings the force counts for a design in `surface_mode` read as `eval_mode` ('front',
/// 'back' or 'total').
pub fn counted_sides(surface_mode: &str, eval_mode: &str) -> Sides {
    let whole =
        eval_mode == "total" || surface_mode == "symmetric" || surface_mode == "both_independent";
    if whole {
        return Sides {
            front: true,
            back: true,
        };
    }
    Sides {
        front: surface_mode != "back_only",
        back: surface_mode == "back_only",
    }
}

/// One film as the window lists it, with what the energies need.
struct Entry {
    side: &'static str,
    layer_number: usize,
    material_key: String,
    material_id: Option<String>,
    material_name: String,
    mechanical: Mechanical,
    stress_pa: f64,
    states_stress: bool,
    thickness_m: f64,
}

impl Entry {
    fn film(&self) -> Film {
        Film {
            stress_pa: self.stress_pa,
            thickness_m: self.thickness_m,
        }
    }

    // The film as the energies read it: a film whose material states no stress carries none in the
    // force, but its strain energy is unknown rather than zero.
    fn energy_film(&self) -> EnergyFilm {
        EnergyFilm {
            stress_pa: self.states_stress.then_some(self.stress_pa),
            thickness_m: self.thickness_m,
            youngs_pa: self.mechanical.youngs_modulus_pa(),
            poissons_ratio: self.mechanical.poissons_ratio,
            surface_energy_jm2: self.mechanical.surface_energy_jm2,
        }
    }
}

// The layers of a side from the substrate outwards: the front list is stored outermost first, the
// back list substrate side first.
fn films_of(
    design: &Design,
    layers: &[Layer],
    side: &'static str,
    run: Option<&Run>,
) -> Result<Vec<Entry>, DesignError> {
    let ordered: Vec<&Layer> = if side == "back" {
        layers.iter().collect()
    } else {
        layers.iter().rev().collect()
    };
    ordered
        .into_iter()
        .enumerate()
        .map(|(index, layer)| {
            let id = layer.material.clone().filter(|m| !m.is_empty());
            let material = id.as_deref().map(|id| resolve(design, id)).transpose()?;
            let mechanical = Mechanical::of(material.as_ref());
            Ok(Entry {
                side,
                layer_number: index + 1,
                material_key: material
                    .as_ref()
                    .map(|m| m.id().to_string())
                    .unwrap_or_default(),
                material_name: material
                    .as_ref()
                    .map(|m| m.name().to_string())
                    .filter(|n| !n.is_empty())
                    .or_else(|| id.clone())
                    .unwrap_or_else(|| "?".to_string()),
                material_id: id,
                stress_pa: layer_stress_pa(&mechanical, run),
                states_stress: mechanical.intrinsic_stress_mpa.is_some(),
                thickness_m: layer.thickness_nm() * NM,
                mechanical,
            })
        })
        .collect()
}

fn resolve(design: &Design, id: &str) -> Result<Material, DesignError> {
    design.material(id).map(std::borrow::Cow::into_owned)
}

/// A coating's rows and what it contributes to the whole part.
struct SideResult {
    rows: Vec<StressFilm>,
    thicknesses_nm: Vec<f64>,
    force_nm: f64,
    strain_energy: Option<f64>,
    cracking: Option<f64>,
}

fn side_result(
    entries: &[Entry],
    plate: &Plate,
    substrate_surface_energy: Option<f64>,
) -> SideResult {
    let energy_films: Vec<EnergyFilm> = entries.iter().map(Entry::energy_film).collect();
    let energies: Vec<Option<f64>> = energy_films.iter().map(strain_energy_jm2).collect();
    let factors = delamination_factors(&energy_films, substrate_surface_energy);
    let films: Vec<Film> = entries.iter().map(Entry::film).collect();
    let forces = interface_forces_nm(&films);
    // The shear parameter sums the elastic constants of every film. One that states none would
    // drop out of that sum and leave k too large, so it is withheld rather than computed from part
    // of the stack.
    let elastic: Option<Vec<ElasticFilm>> = entries
        .iter()
        .map(|e| {
            Some(ElasticFilm {
                thickness_m: e.thickness_m,
                youngs_pa: e.mechanical.youngs_modulus_pa().filter(|v| *v > 0.0)?,
                poissons_ratio: e.mechanical.poissons_ratio?,
            })
        })
        .collect();
    let shear = elastic.and_then(|films| shear_parameter_per_m(&films, plate));
    let rows = entries
        .iter()
        .enumerate()
        .map(|(index, e)| StressFilm {
            side: e.side,
            layer_number: e.layer_number,
            material_id: e.material_id.clone(),
            material_name: e.material_name.clone(),
            thickness_nm: e.thickness_m / NM,
            stress_mpa: e.states_stress.then(|| e.stress_pa / MPA),
            strain_energy: energies[index],
            delamination: factors[index],
            shear_mpa: edge_shear_pa(shear, forces[index]).map(|pa| pa / MPA),
        })
        .collect();
    SideResult {
        rows,
        thicknesses_nm: entries.iter().map(|e| e.thickness_m / NM).collect(),
        force_nm: forces.first().copied().unwrap_or(0.0),
        // A partial sum reads as a small one, so both totals need every film.
        strain_energy: energies.iter().copied().sum::<Option<f64>>(),
        cracking: if entries.is_empty() {
            Some(0.0)
        } else {
            cracking_parameter(&energy_films)
        },
    }
}

fn add_or_none(a: Option<f64>, b: Option<f64>) -> Option<f64> {
    Some(a? + b?)
}

// The constants the stress leaves out, one entry per material that leaves something out, in the
// order the layers meet it. The substrate is named too, since the curvature and the lowest
// delamination factor read its constants; one that is also a film is not listed again, since the
// film's entry already names them.
fn missing_constants(
    entries: &[Entry],
    substrate: &SubstrateBundle,
) -> Vec<StressMissingConstants> {
    let mut missing = Vec::new();
    let mut seen: Vec<&str> = Vec::new();
    for entry in entries {
        if seen.contains(&entry.material_key.as_str()) {
            continue;
        }
        seen.push(&entry.material_key);
        let mut fields: Vec<&str> = entry.mechanical.missing_stress_fields();
        if entry.mechanical.surface_energy_jm2.is_none() {
            fields.push("surfaceEnergyJm2");
        }
        if !fields.is_empty() {
            missing.push(StressMissingConstants {
                material_id: entry.material_id.clone(),
                name: entry.material_name.clone(),
                fields,
            });
        }
    }
    let stated = |name: &str| match name {
        "youngsModulusGPa" => substrate.mechanical.youngs_modulus_gpa.is_some(),
        "poissonsRatio" => substrate.mechanical.poissons_ratio.is_some(),
        "linearExpansionPerK" => substrate.mechanical.linear_expansion_per_k.is_some(),
        _ => substrate.mechanical.surface_energy_jm2.is_some(),
    };
    let fields: Vec<&str> = SUBSTRATE_FIELDS
        .iter()
        .copied()
        .filter(|f| !stated(f))
        .collect();
    if !fields.is_empty() && !seen.contains(&substrate.material_key.as_str()) {
        missing.push(StressMissingConstants {
            material_id: Some(substrate.material_id.clone()),
            name: substrate.material_name.clone(),
            fields,
        });
    }
    missing
}

/// The substrate as the analysis reads it.
struct SubstrateBundle {
    material_id: String,
    material_key: String,
    material_name: String,
    mechanical: Mechanical,
    thickness_m: f64,
    radius_m: Option<f64>,
}

/// The whole analysis for one design: `{ run, substrate, sides, bothSides, rows, whole, missing }`.
/// `eval_mode` is 'front', 'back' or 'total', how the design is scored.
///
/// # Errors
/// A material of the substrate or of a counted layer that resolves nowhere.
pub fn analyze(design: &Design, eval_mode: &str) -> Result<Value, DesignError> {
    analyze_view(design, eval_mode)
        .map(|view| serde_json::to_value(view).expect("the stress result is representable as JSON"))
}

fn analyze_view(design: &Design, eval_mode: &str) -> Result<StressView, DesignError> {
    let substrate_id = design.substrate.material.clone();
    let material = resolve(design, &substrate_id)?;
    let mechanical = Mechanical::of(Some(&material));
    let run = stress_run(design.other.get("stress"), &mechanical);
    let bundle = SubstrateBundle {
        material_key: material.id().to_string(),
        material_name: Some(material.name().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| substrate_id.clone()),
        material_id: substrate_id,
        thickness_m: design.substrate.thickness_mm.unwrap_or(0.0) * MM,
        radius_m: design
            .substrate
            .other
            .get("diameterMm")
            .and_then(Value::as_f64)
            .filter(|d| d.is_finite())
            .map(|d| d * MM / 2.0),
        mechanical,
    };
    let plate = Plate {
        biaxial_pa: bundle.mechanical.biaxial_modulus_pa(),
        youngs_pa: bundle.mechanical.youngs_modulus_pa(),
        poissons_ratio: bundle.mechanical.poissons_ratio,
        thickness_m: bundle.thickness_m,
    };
    let surface_mode = design.surface_mode();
    let sides = counted_sides(surface_mode, eval_mode);

    let back_layers: Vec<Layer> = if surface_mode == "symmetric" {
        design.front_layers.iter().rev().cloned().collect()
    } else {
        design.back_layers.clone()
    };
    let front = if sides.front {
        films_of(design, &design.front_layers, "front", run.as_ref())?
    } else {
        Vec::new()
    };
    let back = if sides.back {
        films_of(design, &back_layers, "back", run.as_ref())?
    } else {
        Vec::new()
    };
    let front_result = side_result(&front, &plate, bundle.mechanical.surface_energy_jm2);
    let back_result = side_result(&back, &plate, bundle.mechanical.surface_energy_jm2);

    let (front_sign, back_sign) =
        force_signs(&front_result.thicknesses_nm, &back_result.thicknesses_nm);
    let force_nm = front_sign * front_result.force_nm + back_sign * back_result.force_nm;
    let curvature = curvature_per_m(force_nm, &plate);
    let deflection = centre_deflection_m(curvature, bundle.radius_m);
    let all: Vec<Entry> = front.into_iter().chain(back).collect();
    let both_sides = !front_result.rows.is_empty() && !back_result.rows.is_empty();

    let missing = missing_constants(&all, &bundle);
    Ok(StressView {
        run,
        substrate: StressSubstrate {
            material_id: bundle.material_id,
            material_name: bundle.material_name,
            thickness_m: bundle.thickness_m,
            radius_m: bundle.radius_m,
        },
        sides,
        both_sides,
        rows: front_result
            .rows
            .into_iter()
            .chain(back_result.rows)
            .collect(),
        whole: StressWhole {
            force_nm,
            radius_m: radius_m(curvature),
            deflection_um: deflection.map(|d| d / UM),
            strain_energy: add_or_none(front_result.strain_energy, back_result.strain_energy),
            cracking: add_or_none(front_result.cracking, back_result.cracking),
        },
        missing,
    })
}
