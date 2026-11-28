//! A plane-parallel plate with a coating on its front face and a bare back face, read at one
//! wavelength: the geometry of a witness chip in a deposition chamber. Light reaches the coated
//! face from the ambient medium, crosses the plate and leaves its bare back face into the same
//! ambient medium, and the beams that bounce between the faces add in irradiance.

use crate::error::OpticsError;
use crate::total::{Pass, substrate_pass, substrate_ray, total};
use num_complex::Complex64;
use tmmcore::{
    GridLayer, GridStack, GridValues, GrowingStack, MonitorSample, Polarization, PolarizedSpectrum,
    SpectralStack, Stack, SurfacePowers, coefficients, growing_stack,
};

/// R, T and A of the plate in one polarization.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChipReading {
    pub reflectance: f64,
    pub transmittance: f64,
    pub absorptance: f64,
}

/// The plate's reading in s and p light.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChipSignal {
    pub s: ChipReading,
    pub p: ChipReading,
}

/// A witness chip with a fixed coating below the layer being grown. Keeps the
/// matrix products, bare back-face powers and bulk attenuation between scans.
pub struct GrowingChip {
    stack: GrowingStack,
    slab: Vec<ChipSlab>,
}

struct ChipSlab {
    back_s: Pass,
    back_p: Pass,
    bulk: f64,
}

impl GrowingChip {
    pub fn new(
        stack: &SpectralStack<'_>,
        wavelengths: &[f64],
        angle_deg: f64,
        thickness_mm: f64,
        top: GridValues<'_, Complex64>,
    ) -> Result<Self, OpticsError> {
        let mut growing = growing_stack(stack, wavelengths, GridValues::Constant(angle_deg))?;
        growing.set_top(top)?;
        let sin_theta = angle_deg.to_radians().sin();
        let at = |values, i: usize| match values {
            GridValues::Constant(value) => value,
            GridValues::Samples(values) => values[i],
        };
        let slab = wavelengths
            .iter()
            .enumerate()
            .map(|(i, &lambda)| {
                let ambient: Complex64 = at(stack.incident, i);
                let substrate: Complex64 = at(stack.substrate, i);
                let ray = substrate_ray(ambient.re, substrate.re, sin_theta);
                let backwards = Stack {
                    incident: substrate,
                    substrate: ambient,
                    layers: &[],
                };
                let bare = |pol| {
                    let power = coefficients(lambda, ray.angle_deg, pol, &backwards)?.rta;
                    Ok::<_, OpticsError>(Pass {
                        reflectance: power.reflectance,
                        transmittance: power.transmittance,
                    })
                };
                Ok::<_, OpticsError>(ChipSlab {
                    back_s: bare(Polarization::S)?,
                    back_p: bare(Polarization::P)?,
                    bulk: substrate_pass(substrate.im, thickness_mm, lambda, ray.cos_theta),
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self {
            stack: growing,
            slab,
        })
    }

    pub fn sample<'a>(
        &'a self,
        thickness_nm: f64,
        scratch: &'a mut Vec<MonitorSample>,
    ) -> Result<impl Iterator<Item = ChipSignal> + 'a, OpticsError> {
        self.stack.sample_into(thickness_nm, scratch)?;
        Ok(self.slab.iter().zip(scratch.iter()).map(|(slab, raw)| {
            let reading = |front: SurfacePowers, back| {
                let forward = Pass {
                    reflectance: front.reflectance,
                    transmittance: front.transmittance,
                };
                let reverse = Pass {
                    reflectance: front.reverse_reflectance,
                    ..forward
                };
                let whole = total(forward, reverse, back, slab.bulk);
                ChipReading {
                    reflectance: whole.reflectance,
                    transmittance: whole.transmittance,
                    absorptance: whole.absorptance,
                }
            };
            ChipSignal {
                s: reading(raw.s, slab.back_s),
                p: reading(raw.p, slab.back_p),
            }
        }))
    }
}

impl ChipSignal {
    /// Natural light: the mean of s and p.
    pub fn average(&self) -> ChipReading {
        ChipReading {
            reflectance: (self.s.reflectance + self.p.reflectance) / 2.0,
            transmittance: (self.s.transmittance + self.p.transmittance) / 2.0,
            absorptance: (self.s.absorptance + self.p.absorptance) / 2.0,
        }
    }
}

/// R, T and A at `wavelength_nm` of a plate of `substrate` index and `substrate_thickness_mm`
/// in the ambient medium `ambient`, light arriving at `angle_deg` from the normal, carrying
/// `layers` on its front face. The layers are `(index n + ik, thickness nm)` listed as light
/// meets them, outermost first; one of no thickness is left out. The back face is bare. The
/// substrate's bulk absorbs over its thickness, and `A` is what the coating and the bulk take
/// together.
///
/// # Errors
/// The transfer-matrix kernel's error for an index that is not usable.
pub fn chip_signal(
    wavelength_nm: f64,
    angle_deg: f64,
    ambient: Complex64,
    substrate: Complex64,
    substrate_thickness_mm: f64,
    layers: &[(Complex64, f64)],
) -> Result<ChipSignal, OpticsError> {
    let sin_theta0 = (angle_deg * std::f64::consts::PI / 180.0).sin();
    let ray = substrate_ray(ambient.re, substrate.re, sin_theta0);
    let front: Vec<GridLayer> = layers
        .iter()
        .filter(|(_, thickness)| *thickness > 0.0)
        .map(|&(index, thickness_nm)| GridLayer {
            index: vec![index],
            thickness_nm,
        })
        .collect();
    let wavelengths = [wavelength_nm];
    let forward = tmmcore::spectrum(
        &wavelengths,
        &[angle_deg],
        &GridStack {
            incident: vec![ambient],
            substrate: vec![substrate],
            layers: front.clone(),
        },
    )?;
    // From inside the plate the coating is met in the opposite order, into the ambient medium.
    let reverse = tmmcore::spectrum(
        &wavelengths,
        &[ray.angle_deg],
        &GridStack {
            incident: vec![substrate],
            substrate: vec![ambient],
            layers: front.into_iter().rev().collect(),
        },
    )?;
    let back = tmmcore::spectrum(
        &wavelengths,
        &[ray.angle_deg],
        &GridStack {
            incident: vec![substrate],
            substrate: vec![ambient],
            layers: Vec::new(),
        },
    )?;
    let bulk = substrate_pass(
        substrate.im,
        substrate_thickness_mm,
        wavelength_nm,
        ray.cos_theta,
    );
    let reading = |f: &PolarizedSpectrum, r: &PolarizedSpectrum, b: &PolarizedSpectrum| {
        let pass = |from: &PolarizedSpectrum| Pass {
            reflectance: from.reflectance[0],
            transmittance: from.transmittance[0],
        };
        let whole = total(pass(f), pass(r), pass(b), bulk);
        ChipReading {
            reflectance: whole.reflectance,
            transmittance: whole.transmittance,
            absorptance: whole.absorptance,
        }
    };
    Ok(ChipSignal {
        s: reading(&forward.s, &reverse.s, &back.s),
        p: reading(&forward.p, &reverse.p, &back.p),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bare_plate_of_index_1_52_in_air_reads_91_8_percent() {
        // Macleod 5th ed., Eq. 2.165 for a plate of two equal faces: R = ((n-1)/(n+1))^2 per
        // face, T = (1 - R) / (1 + R) = 0.918.
        let n = Complex64::new(1.52, 0.0);
        let air = Complex64::new(1.0, 0.0);
        let reading = chip_signal(550.0, 0.0, air, n, 1.0, &[]).unwrap().average();
        let face = ((1.52_f64 - 1.0) / (1.52 + 1.0)).powi(2);
        assert!((reading.transmittance - (1.0 - face) / (1.0 + face)).abs() < 1e-14);
        assert!((reading.transmittance - 0.918).abs() < 1e-3);
        assert!(reading.absorptance < 1e-14);
    }

    #[test]
    fn a_layer_of_no_thickness_changes_nothing() {
        let n = Complex64::new(1.52, 0.0);
        let air = Complex64::new(1.0, 0.0);
        let film = Complex64::new(2.3, 0.0);
        let bare = chip_signal(550.0, 30.0, air, n, 1.0, &[]).unwrap();
        assert_eq!(
            bare,
            chip_signal(550.0, 30.0, air, n, 1.0, &[(film, 0.0)]).unwrap()
        );
    }
}
