//! The electric field through one coating of a design: [`tmmcore::field_profile`] with
//! the design's materials read at the wavelength asked for.
//!
//! Natural light is the mean of the s and p fields: unpolarized light carries half
//! its irradiance in each polarization, and `|E|^2` is an energy quantity, so its
//! `|E|^2` is the mean of the two, as unpolarized reflectance is `(Rs + Rp) / 2`
//! (Macleod, Thin-Film Optical Filters, 5th ed., chapter 5, Beam Splitters Using
//! Dielectric Layers). The square of the field is what sets the intrinsic damage
//! level (chapter 16.8, Laser Damage).

use crate::error::OpticsError;
use tf_design::Design;
use tmmcore::{FieldProfile, Layer, Polarization, Stack, field_profile};

/// Samples across each layer.
pub const FIELD_SAMPLES_PER_LAYER: usize = 60;

/// Which coating.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldSide {
    /// From the incident medium through the front layers onto the substrate.
    Front,
    /// From the exit medium through the back layers, taken in the reverse of the
    /// order the design lists them, onto the substrate.
    Back,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldPolarization {
    S,
    P,
    /// Natural light: the mean of s and p.
    Average,
}

/// One layer that takes part, in the order light meets it.
#[derive(Clone, Debug, PartialEq)]
pub struct FieldLayer {
    pub material_id: String,
    pub thickness_nm: f64,
    /// n and k of the material at the wavelength of the field.
    pub index_nk: [f64; 2],
    /// The real index of the material at the reference wavelength, which the optical
    /// depth axes measure with; NaN where the material has none there.
    pub reference_index: f64,
}

/// The field of one coating. `s` and `p` are present for the polarizations asked for,
/// `average` for natural light.
#[derive(Clone, Debug, PartialEq)]
pub struct DesignField {
    pub s: Option<FieldProfile>,
    pub p: Option<FieldProfile>,
    pub average: Option<FieldProfile>,
    /// The real index of the incident medium at the wavelength: a beam of a given
    /// irradiance carries amplitude `1 / sqrt(n)` of what it would in vacuum.
    pub incident_index: f64,
    pub layers: Vec<FieldLayer>,
    /// The wavelength the depth axes are measured at, in nm.
    pub reference_nm: f64,
}

/// The mean of two profiles over the same stack, sample by sample and component by
/// component, so a component read on its own is the mean of that component.
fn unpolarized(s: &FieldProfile, p: &FieldProfile) -> FieldProfile {
    let mean = |a: &[f64], b: &[f64]| -> Vec<f64> {
        a.iter().zip(b).map(|(a, b)| (a + b) / 2.0).collect()
    };
    FieldProfile {
        e2: mean(&s.e2, &p.e2),
        e2_tangential: mean(&s.e2_tangential, &p.e2_tangential),
        e2_normal: mean(&s.e2_normal, &p.e2_normal),
        ..s.clone()
    }
}

/// The field through one coating of `design` at `wavelength_nm` and `angle_deg` (in
/// the medium the light comes from). `reference_nm` is the wavelength the depth axes
/// are measured at; none takes the design's own, and a design with none the wavelength
/// of the field. `None` where the side has no layer of positive thickness.
///
/// A material of the design that does not resolve is an error, and so is one with no
/// real, positive index at the wavelength, as for a spectrum.
pub fn design_field(
    design: &Design,
    side: FieldSide,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: FieldPolarization,
    reference_nm: Option<f64>,
    points_per_layer: usize,
) -> Result<Option<DesignField>, OpticsError> {
    let listed = match side {
        FieldSide::Front => &design.front_layers,
        FieldSide::Back => &design.back_layers,
    };
    if listed.is_empty() {
        return Ok(None);
    }
    let reference_nm = reference_nm
        .filter(|nm| *nm > 0.0)
        .or(design.reference_wavelength_nm.filter(|nm| *nm > 0.0))
        .unwrap_or(wavelength_nm);
    let incident_id = match side {
        FieldSide::Front => design.incident_medium(),
        FieldSide::Back => design.exit_medium(),
    };
    let incident = design.material(incident_id)?.nk(wavelength_nm);
    let substrate = design
        .material(&design.substrate.material)?
        .nk(wavelength_nm);

    let in_order: Vec<&tf_design::Layer> = match side {
        FieldSide::Front => listed.iter().collect(),
        FieldSide::Back => listed.iter().rev().collect(),
    };
    let mut layers = Vec::new();
    let mut stack_layers = Vec::new();
    for layer in in_order.into_iter().filter(|l| l.is_present()) {
        let id = layer.material.as_deref().unwrap_or("");
        let material = design.material(id)?;
        let nk = material.nk(wavelength_nm);
        layers.push(FieldLayer {
            material_id: id.to_string(),
            thickness_nm: layer.thickness_nm(),
            index_nk: [nk.n, nk.k],
            reference_index: material.nk(reference_nm).n,
        });
        stack_layers.push(Layer {
            index: material.nk(wavelength_nm).complex(),
            thickness_nm: layer.thickness_nm(),
        });
    }
    if layers.is_empty() {
        return Ok(None);
    }

    let stack = Stack {
        incident: incident.complex(),
        substrate: substrate.complex(),
        layers: &stack_layers,
    };
    let compute = |pol| field_profile(wavelength_nm, angle_deg, pol, &stack, points_per_layer);
    let (s, p, average) = match polarization {
        FieldPolarization::S => (Some(compute(Polarization::S)?), None, None),
        FieldPolarization::P => (None, Some(compute(Polarization::P)?), None),
        FieldPolarization::Average => {
            let (s, p) = (compute(Polarization::S)?, compute(Polarization::P)?);
            let average = unpolarized(&s, &p);
            (Some(s), Some(p), Some(average))
        }
    };
    Ok(Some(DesignField {
        s,
        p,
        average,
        incident_index: incident.n,
        layers,
        reference_nm,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(e2: &[f64], tangential: &[f64], normal: &[f64]) -> FieldProfile {
        FieldProfile {
            z_nm: vec![0.0, 1.0],
            e2: e2.to_vec(),
            e2_tangential: tangential.to_vec(),
            e2_normal: normal.to_vec(),
            layer_bounds_nm: vec![0.0, 1.0],
            layer_count: 1,
        }
    }

    #[test]
    fn natural_light_is_the_mean_of_s_and_p_component_by_component() {
        let s = profile(&[1.0, 2.0], &[1.0, 2.0], &[0.0, 0.0]);
        let p = profile(&[3.0, 4.0], &[2.0, 3.0], &[2.0, 3.0]);
        let mean = unpolarized(&s, &p);
        assert_eq!(mean.e2, vec![2.0, 3.0]);
        assert_eq!(mean.e2_tangential, vec![1.5, 2.5]);
        assert_eq!(mean.e2_normal, vec![1.0, 1.5]);
        assert_eq!(mean.z_nm, s.z_nm);
    }
}
