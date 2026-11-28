//! A plane-parallel plate with a coating on its front face and a bare back face, read at one
//! wavelength: the geometry of a witness chip in a deposition chamber. Light reaches the coated
//! face from the ambient medium, crosses the plate and leaves its bare back face into the same
//! ambient medium, and the beams that bounce between the faces add in irradiance.

use crate::error::OpticsError;
use crate::total::SubstratePass;
use num_complex::Complex64;
use tmmcore::{
    GridValues, GrowingStack, Layer, MonitorSample, Polarization, Rta, SpectralStack, Stack,
    SurfacePowers, coefficients, growing_stack,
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
    back: [Rta; 2],
    reverse_ratio: [f64; 2],
    pass: SubstratePass,
    absorbing_front: Option<ChipFront>,
}

struct ChipFront {
    wavelength_nm: f64,
    angle_deg: f64,
    ambient: Complex64,
    substrate: Complex64,
    top: Complex64,
    finished: Vec<Layer>,
}

impl ChipFront {
    fn absorptance(&self, thickness_nm: f64) -> Result<[f64; 2], OpticsError> {
        let mut layers = vec![Layer {
            index: self.top,
            thickness_nm,
        }];
        layers.extend_from_slice(&self.finished);
        let stack = Stack {
            incident: self.ambient,
            substrate: self.substrate,
            layers: &layers,
        };
        let power = |pol| {
            Ok::<_, OpticsError>(
                coefficients(self.wavelength_nm, self.angle_deg, pol, &stack)?
                    .rta
                    .absorptance,
            )
        };
        Ok([power(Polarization::S)?, power(Polarization::P)?])
    }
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
                let slab = SubstratePass::new(ambient, substrate, angle_deg, thickness_mm, lambda);
                let front = Stack {
                    incident: ambient,
                    substrate,
                    layers: &[],
                };
                let reverse = Stack {
                    incident: substrate,
                    substrate: ambient,
                    layers: &[],
                };
                let bare = |pol| -> Result<_, OpticsError> {
                    let back = slab.surface(lambda, pol, &reverse)?;
                    let t = coefficients(lambda, angle_deg, pol, &front)?
                        .rta
                        .transmittance;
                    // Reciprocity makes T_reverse/T_forward independent of the coating.
                    Ok((back, if t > 0.0 { back.transmittance / t } else { 0.0 }))
                };
                let (s, p) = (bare(Polarization::S)?, bare(Polarization::P)?);
                let absorbing_front = (ambient.im != 0.0).then(|| ChipFront {
                    wavelength_nm: lambda,
                    angle_deg,
                    ambient,
                    substrate,
                    top: at(top, i),
                    finished: stack
                        .layers
                        .iter()
                        .map(|l| Layer {
                            index: at(l.index, i),
                            thickness_nm: l.thickness_nm,
                        })
                        .collect(),
                });
                Ok::<_, OpticsError>(ChipSlab {
                    back: [s.0, p.0],
                    reverse_ratio: [s.1, p.1],
                    pass: slab,
                    absorbing_front,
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
        let absorption = self
            .slab
            .iter()
            .filter_map(|s| s.absorbing_front.as_ref())
            .map(|front| front.absorptance(thickness_nm))
            .collect::<Result<Vec<_>, _>>()?;
        let mut absorption = absorption.into_iter();
        Ok(self
            .slab
            .iter()
            .zip(scratch.iter())
            .map(move |(slab, raw)| {
                let front_a = slab
                    .absorbing_front
                    .as_ref()
                    .and_then(|_| absorption.next());
                let reading = |front: SurfacePowers, i: usize| {
                    let f = Rta {
                        reflectance: front.reflectance,
                        transmittance: front.transmittance,
                        absorptance: front_a.map_or_else(
                            || (1.0 - front.reflectance - front.transmittance).max(0.0),
                            |a| a[i],
                        ),
                    };
                    let r = Rta {
                        reflectance: front.reverse_reflectance,
                        transmittance: front.transmittance * slab.reverse_ratio[i],
                        absorptance: 0.0,
                    };
                    slab.pass.plate(f, r, slab.back[i]).powers().into()
                };
                ChipSignal {
                    s: reading(raw.s, 0),
                    p: reading(raw.p, 1),
                }
            }))
    }
}

impl From<Rta> for ChipReading {
    fn from(r: Rta) -> Self {
        Self {
            reflectance: r.reflectance,
            transmittance: r.transmittance,
            absorptance: r.absorptance,
        }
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
    let slab = SubstratePass::new(
        ambient,
        substrate,
        angle_deg,
        substrate_thickness_mm,
        wavelength_nm,
    );
    let layers: Vec<_> = layers
        .iter()
        .filter(|(_, d)| *d > 0.0)
        .map(|&(index, thickness_nm)| Layer {
            index,
            thickness_nm,
        })
        .collect();
    let reversed: Vec<_> = layers.iter().rev().copied().collect();
    let front = Stack {
        incident: ambient,
        substrate,
        layers: &layers,
    };
    let reverse = Stack {
        incident: substrate,
        substrate: ambient,
        layers: &reversed,
    };
    let reading = |pol| -> Result<_, OpticsError> {
        let f = coefficients(wavelength_nm, angle_deg, pol, &front)?.rta;
        let r = slab.surface(wavelength_nm, pol, &reverse)?;
        let b = slab.surface(
            wavelength_nm,
            pol,
            &Stack {
                layers: &[],
                ..reverse
            },
        )?;
        Ok(slab.plate(f, r, b).powers().into())
    };
    Ok(ChipSignal {
        s: reading(Polarization::S)?,
        p: reading(Polarization::P)?,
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
    fn growing_and_completed_chips_agree_in_absorbing_media() {
        let substrate = Complex64::new(1.2, 0.35);
        let top = Complex64::new(1.8, 0.04);
        let fixed = Complex64::new(1.38, 0.0);
        let wavelengths = [550.0, 750.0];
        let ambient = [Complex64::new(1.0, 0.0), Complex64::new(1.65, 0.08)];
        let layers = [Layer {
            index: GridValues::Constant(fixed),
            thickness_nm: 61.0,
        }];
        let stack = SpectralStack {
            incident: GridValues::Samples(&ambient),
            substrate: GridValues::Constant(substrate),
            layers: &layers,
        };
        let growing = GrowingChip::new(
            &stack,
            &wavelengths,
            58.0,
            0.00023,
            GridValues::Constant(top),
        )
        .unwrap();
        let mut scratch = Vec::new();
        for d in [0.0, 100.0] {
            for (i, got) in growing.sample(d, &mut scratch).unwrap().enumerate() {
                let want = chip_signal(
                    wavelengths[i],
                    58.0,
                    ambient[i],
                    substrate,
                    0.00023,
                    &[(top, d), (fixed, 61.0)],
                )
                .unwrap();
                for (a, b) in [(got.s, want.s), (got.p, want.p)] {
                    assert!((a.reflectance - b.reflectance).abs() < 2e-13);
                    assert!((a.transmittance - b.transmittance).abs() < 2e-13);
                    assert!((a.absorptance - b.absorptance).abs() < 2e-13);
                }
            }
        }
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
