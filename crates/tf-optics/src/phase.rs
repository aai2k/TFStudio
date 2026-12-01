//! Phase, group delay, GDD and TOD of a design at one wavelength.
//! The calculation uses the `tmmcore` kernel ([`tmmcore::coefficient_phase`]) and its conventions
//! and units hold: `phase_rad` is Macleod's phase (the negative of `atan2(Im, Re)`
//! here), GD, GDD and TOD are in fs, fs^2 and fs^3.
//!
//! A [`PhaseEvaluator`] resolves a design's materials once and then evaluates any
//! number of wavelengths. Three sides:
//!
//! - `Front`: the front coating from the incident medium onto the substrate.
//! - `Back`: the back coating as light arrives from the exit medium, its layers met
//!   in the reverse of the order the design lists them.
//! - `Whole`: transmission only, the first pulse through the part: the front
//!   coating, one transit of the substrate at the design's thickness and the back
//!   coating. The back coating is a stack embedded in the substrate at the angle
//!   held fixed outside it, so the angle inside disperses; its incident sine is a
//!   jet. The three add in phase, GD, GDD and TOD and multiply in `|t|^2`.
//!
//! A point where a material has no third-order derivatives, or the coefficient is
//! exactly zero, has no value and says why. A wavelength outside the data of a
//! material is not that: a table holds its end value and a formula is
//! extrapolated, so a value exists, and the point names the first material it was
//! taken outside of.

use crate::dispersion::{IndexJet, index_jet};
use crate::error::OpticsError;
use std::borrow::Cow;
use std::f64::consts::PI;
use tf_design::Design;
use tf_materials::{KnotSide, Material, Model, ModelPart};
use tmmcore::{JetLayer, JetStack, Polarization, coefficient_jets, coefficient_phase};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PhaseSide {
    Front,
    Back,
    Whole,
}

impl PhaseSide {
    pub fn from_name(name: &str) -> Option<PhaseSide> {
        match name {
            "front" => Some(PhaseSide::Front),
            "back" => Some(PhaseSide::Back),
            "whole" => Some(PhaseSide::Whole),
            _ => None,
        }
    }
}

/// Which amplitude coefficient the phase is read from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Coefficient {
    Reflection,
    Transmission,
}

/// Polarization of a delay evaluation; `Average` is natural light, the mean of s
/// and p.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PolarizationChoice {
    S,
    P,
    Average,
}

/// The quantities of one point. NaN where a quantity of an average is not finite
/// in both polarizations.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PhaseValues {
    pub phase_rad: f64,
    pub gd_fs: f64,
    pub gdd_fs2: f64,
    pub tod_fs3: f64,
    pub magnitude_squared: f64,
    /// The substrate's own propagation phase, the part of `phase_rad` that is not
    /// the coatings'; 0 for a single coating. It turns by pi over about 0.1 nm of
    /// wavelength in a millimetre of glass, finer than any step, so a caller that
    /// unwraps along wavelength unwraps the rest and adds this back.
    pub substrate_phase_rad: f64,
}

/// The dispersion model one material of the evaluation was read with, as the window words
/// it: the material by its name or id, or the role it plays when it has neither, and the
/// models of n and k. `parts` is `None` for a material that could not be differentiated.
#[derive(Clone, Debug, PartialEq)]
pub struct ModelEntry {
    /// The English line that tells two entries apart, `material: model`.
    pub key: String,
    pub material: Option<String>,
    /// `incident`, `substrate`, `layer` or `referenceIncident`.
    pub role: &'static str,
    pub parts: Option<(ModelPart, ModelPart)>,
}

impl ModelEntry {
    /// The dispersion model entry for this material.
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "key": self.key,
            "material": self.material,
            "role": self.role,
            "parts": self.parts.as_ref().map(|(n, k)| {
                serde_json::json!({ "n": n.to_json(), "k": k.to_json() })
            }),
        })
    }

    fn of(material: Option<String>, role: &'static str, model: Option<&Model>) -> ModelEntry {
        let label = material.clone().unwrap_or_else(|| role_name(role).to_string());
        let name = model.map_or_else(|| "Unavailable".to_string(), Model::name);
        ModelEntry {
            key: format!("{label}: {name}"),
            material,
            role,
            parts: model.map(|m| (m.n.clone(), m.k.clone())),
        }
    }
}

/// The English name of a role, for a material that has none.
fn role_name(role: &str) -> &'static str {
    match role {
        "incident" => "Incident medium",
        "substrate" => "Substrate",
        "referenceIncident" => "Reference incident medium",
        _ => "Layer",
    }
}

/// The entries of `lists` together, each key once, the first of its key kept.
fn join_entries<'a>(lists: impl IntoIterator<Item = &'a [ModelEntry]>) -> Vec<ModelEntry> {
    let mut joined: Vec<ModelEntry> = Vec::new();
    for entry in lists.into_iter().flatten() {
        if !joined.iter().any(|e| e.key == entry.key) {
            joined.push(entry.clone());
        }
    }
    joined
}

/// One wavelength.
#[derive(Clone, Debug, PartialEq)]
pub struct PhasePoint {
    pub wavelength_nm: f64,
    /// The values, or the reason there are none.
    pub values: Result<PhaseValues, String>,
    /// The name of the first material the point was taken outside the data of.
    pub outside_range: Option<String>,
    /// The lowest continuity order among the materials the point reads: the lowest
    /// order of derivative of n or k a table makes discontinuous at a knot, 3 where none
    /// does. `None` for the mean of two polarizations that has no value, and for the
    /// whole part where a component has none.
    pub continuous_order: Option<i32>,
}

/// A material of the design with the name it is reported under.
struct Medium {
    id: String,
    name: String,
    material: Cow<'static, Material>,
}

impl Medium {
    fn resolve(design: &Design, id: &str, role: &str) -> Result<Medium, OpticsError> {
        let material = design.material(id)?;
        let name = [material.name(), material.id(), role]
            .into_iter()
            .find(|n| !n.is_empty())
            .unwrap_or(role)
            .to_string();
        Ok(Medium {
            id: id.to_string(),
            name,
            material,
        })
    }

    /// The material's own name, or its id, where it has either.
    fn own_name(&self) -> Option<String> {
        [self.material.name(), self.material.id()]
            .into_iter()
            .find(|n| !n.is_empty())
            .map(String::from)
    }
}

/// A coherent pass: the media, the layers in the order light meets them, and the
/// medium the sine of the incident angle is held in, if it is not the incident one.
struct Pass<'a> {
    incident: &'a Medium,
    substrate: &'a Medium,
    reference: Option<&'a Medium>,
    layers: Vec<(&'a Medium, f64)>,
}

/// What one pass or the substrate transit gives.
struct Component {
    outside_range: Option<String>,
    values: Result<PhaseValues, String>,
    /// The lowest continuity order of the materials read.
    continuous_order: Option<i32>,
}

/// The continuity order of a material read at one point. One that could not be
/// differentiated has no smoothness to report: it counts as 1 if a table of it is PCHIP and
/// 0 otherwise.
fn continuity_of(material: &Material, wavelength_nm: f64, knot: Option<KnotSide>, differentiable: bool) -> i32 {
    if differentiable {
        return material.continuous_order_at(wavelength_nm, knot);
    }
    let model = material.model_at(wavelength_nm, knot);
    let pchip = |part: &ModelPart| matches!(part, ModelPart::Table(tf_materials::Interpolation::Pchip));
    i32::from(pchip(&model.n) || pchip(&model.k))
}

pub struct PhaseEvaluator {
    side: PhaseSide,
    coefficient: Coefficient,
    angle_deg: f64,
    incident: Medium,
    substrate: Medium,
    exit: Medium,
    /// The layers that take part (positive thickness), in the order the design
    /// lists them.
    front: Vec<(Medium, f64)>,
    back: Vec<(Medium, f64)>,
    substrate_thickness_mm: f64,
}

impl PhaseEvaluator {
    /// Resolves the materials of `design`. A material that does not resolve is an
    /// error, not Air. `coefficient` is ignored for `Whole`, which is transmission.
    pub fn new(
        design: &Design,
        side: PhaseSide,
        coefficient: Coefficient,
        angle_deg: f64,
    ) -> Result<PhaseEvaluator, OpticsError> {
        let layers = |list: &[tf_design::Layer]| -> Result<Vec<(Medium, f64)>, OpticsError> {
            list.iter()
                .filter(|layer| layer.is_present())
                .map(|layer| {
                    let id = layer.material.as_deref().unwrap_or("");
                    Ok((Medium::resolve(design, id, "Layer")?, layer.thickness_nm()))
                })
                .collect()
        };
        Ok(PhaseEvaluator {
            side,
            coefficient: if side == PhaseSide::Whole {
                Coefficient::Transmission
            } else {
                coefficient
            },
            angle_deg,
            incident: Medium::resolve(design, design.incident_medium(), "Incident medium")?,
            substrate: Medium::resolve(design, &design.substrate.material, "Substrate")?,
            exit: Medium::resolve(design, design.exit_medium(), "Exit medium")?,
            front: layers(&design.front_layers)?,
            back: layers(&design.back_layers)?,
            substrate_thickness_mm: design.substrate_thickness_mm(),
        })
    }

    pub fn side(&self) -> PhaseSide {
        self.side
    }

    /// The materials the side evaluated reads, as `(id, material)`, each id once,
    /// for the notice about a wavelength outside their data.
    pub fn materials(&self) -> Vec<(&str, &Material)> {
        let front = self.front.iter().map(|(m, _)| m);
        let back = self.back.iter().map(|(m, _)| m);
        let media: Vec<&Medium> = match self.side {
            PhaseSide::Front => [&self.incident, &self.substrate]
                .into_iter()
                .chain(front)
                .collect(),
            PhaseSide::Back => [&self.exit, &self.substrate]
                .into_iter()
                .chain(back)
                .collect(),
            PhaseSide::Whole => [&self.incident, &self.substrate, &self.exit]
                .into_iter()
                .chain(front)
                .chain(back)
                .collect(),
        };
        let mut seen: Vec<&str> = Vec::new();
        let mut out = Vec::new();
        for medium in media {
            if !medium.id.is_empty() && !seen.contains(&medium.id.as_str()) {
                seen.push(&medium.id);
                out.push((medium.id.as_str(), medium.material.as_ref()));
            }
        }
        out
    }

    /// The phase quantities at one wavelength, a table knot read as the mean of its two
    /// sides.
    pub fn evaluate(&self, wavelength_nm: f64, polarization: PolarizationChoice) -> PhasePoint {
        self.evaluate_at(wavelength_nm, polarization, None)
    }

    /// The phase quantities at one wavelength, with the one side of a table knot `knot_side`
    /// names where the wavelength is on one. The whole part reads no knot sides: it is the
    /// mean there.
    pub fn evaluate_at(
        &self,
        wavelength_nm: f64,
        polarization: PolarizationChoice,
        knot_side: Option<KnotSide>,
    ) -> PhasePoint {
        match polarization {
            PolarizationChoice::S => self.point(wavelength_nm, Polarization::S, knot_side),
            PolarizationChoice::P => self.point(wavelength_nm, Polarization::P, knot_side),
            PolarizationChoice::Average if self.angle_deg == 0.0 => {
                // At normal incidence the two admittances are equal. Keep the
                // averaging rules for nonfinite values and continuity metadata.
                let point = self.point(wavelength_nm, Polarization::S, knot_side);
                average(point.clone(), point)
            }
            PolarizationChoice::Average => average(
                self.point(wavelength_nm, Polarization::S, knot_side),
                self.point(wavelength_nm, Polarization::P, knot_side),
            ),
        }
    }

    /// The group delay of one transit of the substrate at `wavelength_nm`, at the angle held
    /// fixed outside it, in fs; `None` where the transit has no value.
    pub fn substrate_transit_gd_fs(&self, wavelength_nm: f64) -> Option<f64> {
        self.substrate_transit(wavelength_nm).values.ok().map(|values| values.gd_fs)
    }

    /// The interior table knots of the materials the side evaluated reads, in nm,
    /// ascending: the wavelengths a curve of GDD or TOD can step at. The whole part has none,
    /// as it reads no knot sides.
    pub fn knot_wavelengths_nm(&self) -> Vec<f64> {
        self.collect_knots(|_, _| true)
    }

    /// Knots at which a material used by this coating does not guarantee a
    /// continuous derivative of the requested order.
    pub fn derivative_knots_nm(&self, order: i32) -> Vec<f64> {
        self.collect_knots(|material, nm| material.continuous_order_at(nm, None) < order)
    }

    fn collect_knots(&self, include: impl Fn(&Material, f64) -> bool) -> Vec<f64> {
        let media = match self.side {
            PhaseSide::Whole => return Vec::new(),
            PhaseSide::Front => self.stack_media(&self.incident, &self.front),
            PhaseSide::Back => self.stack_media(&self.exit, &self.back),
        };
        let mut knots = Vec::new();
        for material in media {
            knots.extend(
                material.knot_wavelengths_nm().into_iter().filter(|&nm| include(material, nm))
            );
        }
        knots.sort_by(f64::total_cmp);
        knots.dedup();
        knots
    }

    /// The materials of one side's stack: its incident medium, the substrate and the layers.
    fn stack_media<'a>(
        &'a self,
        incident: &'a Medium,
        layers: &'a [(Medium, f64)],
    ) -> Vec<&'a Material> {
        [incident, &self.substrate]
            .into_iter()
            .chain(layers.iter().map(|(m, _)| m))
            .map(|m| m.material.as_ref())
            .collect()
    }

    fn pass_of(&self, side: PhaseSide) -> Pass<'_> {
        match side {
            PhaseSide::Back => Pass {
                incident: &self.exit,
                substrate: &self.substrate,
                reference: None,
                layers: self.back.iter().rev().map(|(m, d)| (m, *d)).collect(),
            },
            _ => Pass {
                incident: &self.incident,
                substrate: &self.substrate,
                reference: None,
                layers: self.front.iter().map(|(m, d)| (m, *d)).collect(),
            },
        }
    }

    /// The pass through the back coating of the whole part, from the substrate.
    fn back_of_whole(&self) -> Pass<'_> {
        Pass {
            incident: &self.substrate,
            substrate: &self.exit,
            reference: Some(&self.incident),
            layers: self.back.iter().map(|(m, d)| (m, *d)).collect(),
        }
    }

    fn point(&self, wavelength_nm: f64, pol: Polarization, knot: Option<KnotSide>) -> PhasePoint {
        let component = match self.side {
            PhaseSide::Whole => self.whole(wavelength_nm, pol),
            side => self.pass(&self.pass_of(side), wavelength_nm, pol, knot),
        };
        PhasePoint {
            wavelength_nm,
            values: component.values,
            outside_range: component.outside_range,
            continuous_order: component.continuous_order,
        }
    }

    /// The dispersion models the evaluation at `wavelength_nm` reads: one entry for each
    /// material and model, in the order the stack meets them, as the window lists them.
    pub fn model_entries(&self, wavelength_nm: f64, knot_side: Option<KnotSide>) -> Vec<ModelEntry> {
        match self.side {
            PhaseSide::Whole => {
                let substrate = ModelEntry::of(
                    Some(self.substrate.material.name().to_string()).filter(|n| !n.is_empty()),
                    "substrate",
                    Some(&self.substrate.material.model_at(wavelength_nm, None)),
                );
                let front = self.pass_models(&self.pass_of(PhaseSide::Front), wavelength_nm, None);
                let back = self.pass_models(&self.back_of_whole(), wavelength_nm, None);
                join_entries([front.as_slice(), std::slice::from_ref(&substrate), back.as_slice()])
            }
            side => self.pass_models(&self.pass_of(side), wavelength_nm, knot_side),
        }
    }

    /// The media a pass reads, with the role each plays, a material used twice once.
    fn pass_media<'a>(pass: &Pass<'a>) -> Vec<(&'a Medium, &'static str)> {
        let mut used: Vec<(&Medium, &'static str)> =
            vec![(pass.incident, "incident"), (pass.substrate, "substrate")];
        used.extend(pass.layers.iter().map(|(m, _)| (*m, "layer")));
        used.extend(pass.reference.map(|m| (m, "referenceIncident")));
        used
    }

    fn pass_models(&self, pass: &Pass<'_>, wavelength_nm: f64, knot: Option<KnotSide>) -> Vec<ModelEntry> {
        let mut seen: Vec<&str> = Vec::new();
        let entries: Vec<ModelEntry> = Self::pass_media(pass)
            .into_iter()
            .filter(|(medium, _)| {
                // A material met again is the entry of the first time, in that role.
                let first = !seen.contains(&medium.id.as_str());
                seen.push(&medium.id);
                first
            })
            .map(|(medium, role)| {
                let model = medium.material.model_at(wavelength_nm, knot);
                let available = medium.material.dispersion(wavelength_nm, knot).is_some();
                ModelEntry::of(medium.own_name(), role, available.then_some(&model))
            })
            .collect();
        join_entries([entries.as_slice()])
    }

    /// Single-pass transmission through the front coating, the substrate and the
    /// back coating.
    fn whole(&self, wavelength_nm: f64, pol: Polarization) -> Component {
        let front = self.pass(&self.pass_of(PhaseSide::Front), wavelength_nm, pol, None);
        let transit = self.substrate_transit(wavelength_nm);
        let back = self.pass(&self.back_of_whole(), wavelength_nm, pol, None);
        let outside_range = [&front, &transit, &back]
            .iter()
            .find_map(|c| c.outside_range.clone());
        let orders = [front.continuous_order, transit.continuous_order, back.continuous_order];
        let parts = [front.values, transit.values, back.values];
        let mut valid = Vec::with_capacity(3);
        for part in parts {
            match part {
                Ok(values) => valid.push(values),
                Err(reason) => {
                    return Component {
                        outside_range,
                        values: Err(reason),
                        continuous_order: None,
                    };
                }
            }
        }
        let sum = |read: fn(&PhaseValues) -> f64| valid.iter().map(read).sum::<f64>();
        Component {
            outside_range,
            values: Ok(PhaseValues {
                phase_rad: sum(|v| v.phase_rad),
                gd_fs: sum(|v| v.gd_fs),
                gdd_fs2: sum(|v| v.gdd_fs2),
                tod_fs3: sum(|v| v.tod_fs3),
                magnitude_squared: valid[0].magnitude_squared * valid[2].magnitude_squared,
                substrate_phase_rad: valid[1].phase_rad,
            }),
            continuous_order: orders.iter().map(|o| o.unwrap_or(3)).min(),
        }
    }

    /// One transit of the substrate at the angle held fixed outside it: the phase
    /// `2 pi n cos(theta) d / lambda` as a jet in frequency, with `d` the
    /// substrate's thickness.
    fn substrate_transit(&self, wavelength_nm: f64) -> Component {
        let incident = index_jet(&self.incident.material, wavelength_nm, None);
        let substrate = index_jet(&self.substrate.material, wavelength_nm, None);
        let outside_range = [(&self.incident, incident), (&self.substrate, substrate)]
            .iter()
            .find(|(_, j)| j.is_some_and(|j| !j.in_range))
            .map(|(m, _)| m.name.clone());
        let continuous_order = Some(
            [(&self.incident, incident), (&self.substrate, substrate)]
                .iter()
                .map(|(m, j)| continuity_of(&m.material, wavelength_nm, None, j.is_some()))
                .min()
                .unwrap_or(3),
        );
        let (Some(incident), Some(substrate)) = (incident, substrate) else {
            return Component {
                outside_range,
                values: Err("Substrate propagation derivatives are unavailable".to_string()),
                continuous_order,
            };
        };
        let omega = tmmcore::omega_from_wavelength_nm(wavelength_nm);
        let wavelength = tmmcore::Jet::wavelength_of_omega(wavelength_nm, omega);
        let sine_incident = (self.angle_deg * PI / 180.0).sin();
        let transverse = incident.jet.real_part().scale(sine_incident);
        let substrate_sine = transverse / substrate.jet;
        let one = tmmcore::Jet::constant(num_complex::Complex64::new(1.0, 0.0));
        let substrate_cosine = (one - substrate_sine * substrate_sine).sqrt();
        let phase = ((substrate.jet * substrate_cosine) / wavelength)
            .scale(2.0 * PI * self.substrate_thickness_mm * 1e6);
        let d = phase.derivatives();
        Component {
            outside_range,
            values: Ok(PhaseValues {
                phase_rad: -d[0].re,
                gd_fs: d[1].re,
                gdd_fs2: d[2].re,
                tod_fs3: d[3].re,
                magnitude_squared: 1.0,
                substrate_phase_rad: 0.0,
            }),
            continuous_order,
        }
    }

    /// One coherent pass at one polarization, with the one side of a table knot `knot`
    /// names where the wavelength is on one.
    fn pass(
        &self,
        pass: &Pass<'_>,
        wavelength_nm: f64,
        pol: Polarization,
        knot: Option<KnotSide>,
    ) -> Component {
        // The materials in the order the stack reports them: incident, substrate,
        // layers, then the reference medium. A material the stack uses twice is
        // evaluated once.
        let used: Vec<&Medium> = [pass.incident, pass.substrate]
            .into_iter()
            .chain(pass.layers.iter().map(|(m, _)| *m))
            .chain(pass.reference)
            .collect();
        let mut responses: Vec<Option<IndexJet>> = Vec::with_capacity(used.len());
        let mut orders: Vec<i32> = Vec::with_capacity(used.len());
        for (i, medium) in used.iter().enumerate() {
            let (response, order) = match used[..i].iter().position(|m| m.id == medium.id) {
                Some(earlier) => (responses[earlier], orders[earlier]),
                None => {
                    let response = index_jet(&medium.material, wavelength_nm, knot);
                    let order = continuity_of(&medium.material, wavelength_nm, knot, response.is_some());
                    (response, order)
                }
            };
            responses.push(response);
            orders.push(order);
        }
        let continuous_order = orders.iter().copied().min().or(Some(3));
        let outside_range = used
            .iter()
            .zip(&responses)
            .find(|(_, r)| r.is_some_and(|r| !r.in_range))
            .map(|(m, _)| m.name.clone());
        if let Some((medium, _)) = used.iter().zip(&responses).find(|(_, r)| r.is_none()) {
            return Component {
                outside_range,
                values: Err(format!(
                    "{}: third-order material derivatives are unavailable",
                    medium.name
                )),
                continuous_order,
            };
        }
        let jet = |i: usize| responses[i].expect("every response is present").jet;
        let n_layers = pass.layers.len();
        let incident_sine = pass.reference.map(|_| {
            let sine = (self.angle_deg * PI / 180.0).sin();
            jet(2 + n_layers).real_part().scale(sine) / jet(0).real_part()
        });
        let stack = JetStack {
            incident: jet(0),
            substrate: jet(1),
            layers: pass
                .layers
                .iter()
                .enumerate()
                .map(|(i, (_, d))| JetLayer {
                    index: jet(2 + i),
                    thickness_nm: *d,
                })
                .collect(),
            incident_sine,
        };
        let coefficients = match coefficient_jets(wavelength_nm, self.angle_deg, pol, None, &stack)
        {
            Ok(coefficients) => coefficients,
            Err(error) => {
                return Component {
                    outside_range,
                    values: Err(error.to_string()),
                    continuous_order,
                };
            }
        };
        let (coefficient, log_scale, label) = match self.coefficient {
            Coefficient::Reflection => (&coefficients.reflection, 0.0, "Reflection"),
            Coefficient::Transmission => (
                &coefficients.transmission,
                coefficients.transmission_log_scale,
                "Transmission",
            ),
        };
        Component {
            outside_range,
            values: coefficient_phase(coefficient, log_scale)
                .map(|p| PhaseValues {
                    phase_rad: p.phase_rad,
                    gd_fs: p.gd,
                    gdd_fs2: p.gdd,
                    tod_fs3: p.tod,
                    magnitude_squared: p.magnitude_squared,
                    substrate_phase_rad: 0.0,
                })
                .ok_or_else(|| format!("{label} amplitude is exactly zero")),
            continuous_order,
        }
    }
}

/// `value` wrapped to `[-pi, pi)`, as the window does for the mean of two phases.
fn normalize_radians(value: f64) -> f64 {
    ((value + PI) % (2.0 * PI) + 2.0 * PI) % (2.0 * PI) - PI
}

/// Natural light: the mean of s and p. The phase is the mean of the two along
/// the short way round; the other quantities are the plain mean where both are
/// finite and NaN otherwise.
fn average(s: PhasePoint, p: PhasePoint) -> PhasePoint {
    let outside_range = s.outside_range.clone().or(p.outside_range.clone());
    // The mean of two values carries the lower order; one with no value carries none.
    let continuous_order = match (&s.values, &p.values) {
        (Ok(_), Ok(_)) => Some(s.continuous_order.unwrap_or(3).min(p.continuous_order.unwrap_or(3))),
        _ => None,
    };
    let values = match (s.values, p.values) {
        (Ok(sv), Ok(pv)) => {
            let mean = |a: f64, b: f64| {
                if a.is_finite() && b.is_finite() {
                    (a + b) / 2.0
                } else {
                    f64::NAN
                }
            };
            Ok(PhaseValues {
                phase_rad: sv.phase_rad + normalize_radians(pv.phase_rad - sv.phase_rad) / 2.0,
                gd_fs: mean(sv.gd_fs, pv.gd_fs),
                gdd_fs2: mean(sv.gdd_fs2, pv.gdd_fs2),
                tod_fs3: mean(sv.tod_fs3, pv.tod_fs3),
                magnitude_squared: mean(sv.magnitude_squared, pv.magnitude_squared),
                substrate_phase_rad: sv.substrate_phase_rad,
            })
        }
        (Err(reason), _) | (Ok(_), Err(reason)) => Err(reason),
    };
    PhasePoint {
        wavelength_nm: s.wavelength_nm,
        values,
        outside_range,
        continuous_order,
    }
}
