//! Transmittance of a filter at one wavelength, angle and polarization.

use crate::error::FilterError;
use crate::materials::{Materials, Media};
use crate::prototype::Layer;
use crate::target::Pol;
use num_complex::Complex64;
use tmmcore::{Polarization, Stack, coefficients};

/// T at one wavelength between the incident medium and the substrate of `media`. The search reads
/// this tens of millions of times on stacks of a hundred layers, so each material's index is read
/// once per wavelength rather than once per layer. With natural light at normal incidence the two
/// planes are the same wave and one is computed.
pub fn transmittance(
    layers: &[Layer],
    wavelength_nm: f64,
    media: Media<'_>,
    aoi_deg: f64,
    pol: Pol,
) -> Result<f64, FilterError> {
    let m = media.materials;
    let (n_h, n_l) = (m.h(wavelength_nm), m.l(wavelength_nm));
    let (incident, substrate) = (media.incident(wavelength_nm), m.substrate(wavelength_nm));
    transmittance_at(
        layers,
        wavelength_nm,
        (n_h, n_l),
        incident,
        substrate,
        aoi_deg,
        pol,
    )
}

fn transmittance_at(
    layers: &[Layer],
    wavelength_nm: f64,
    (n_h, n_l): (Complex64, Complex64),
    incident: Complex64,
    substrate: Complex64,
    aoi_deg: f64,
    pol: Pol,
) -> Result<f64, FilterError> {
    let stack_layers: Vec<tmmcore::Layer> = layers
        .iter()
        .filter(|l| l.d > 0.0)
        .map(|l| tmmcore::Layer {
            index: if l.tag == crate::materials::Tag::H {
                n_h
            } else {
                n_l
            },
            thickness_nm: l.d,
        })
        .collect();
    let stack = Stack {
        incident,
        substrate,
        layers: &stack_layers,
    };
    let one = |plane: Polarization| -> Result<f64, FilterError> {
        Ok(coefficients(wavelength_nm, aoi_deg, plane, &stack)?
            .rta
            .transmittance)
    };
    match pol {
        Pol::Avg => {
            let s = one(Polarization::S)?;
            if aoi_deg == 0.0 {
                Ok(s)
            } else {
                Ok((s + one(Polarization::P)?) / 2.0)
            }
        }
        Pol::P => one(Polarization::P),
        Pol::S => one(Polarization::S),
    }
}

/// T of `layers` in the embedded case, the substrate on both sides (JS: `embeddedT`).
pub fn embedded_t(
    layers: &[Layer],
    wavelength_nm: f64,
    materials: &Materials,
    aoi_deg: f64,
    pol: Pol,
) -> Result<f64, FilterError> {
    transmittance(
        layers,
        wavelength_nm,
        Media::embedded(materials),
        aoi_deg,
        pol,
    )
}

/// T of `layers` between the real incident medium and the substrate (JS: `spectrumT`).
pub fn incident_t(
    layers: &[Layer],
    wavelength_nm: f64,
    materials: &Materials,
    aoi_deg: f64,
    pol: Pol,
) -> Result<f64, FilterError> {
    transmittance(
        layers,
        wavelength_nm,
        Media::in_incident(materials),
        aoi_deg,
        pol,
    )
}
