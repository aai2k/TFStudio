use crate::error::OpticsError;
use crate::mode::EvalMode;
use crate::total::{Plate, SubstratePass};
use num_complex::Complex64;
use std::collections::HashMap;
use tf_design::Design;
use tmmcore::{GridLayer, GridStack, Layer, Polarization, PolarizedSpectrum, Rta, Spectrum, Stack};

mod batch;
mod trials;
pub use batch::CollimatedBatch;
pub use trials::PlateTrials;

/// R, T and A of `design` at every wavelength of `wavelengths_nm`, in s and p light, at
/// one angle of incidence, for one of the three evaluations of [`EvalMode`]. Natural
/// light is the mean of s and p: [`Spectrum::average`].
///
/// The angle is from the normal, in degrees. It is the angle in the incident medium
/// for `Front` and `Total`, and the angle in the exit medium for `Back`.
///
/// - `Front`: the incident medium, the front layers, and the substrate as the
///   semi-infinite exit medium. Layers of no thickness are left out.
/// - `Back`: light from the exit medium through the back layers, taken in the
///   order light meets them (the reverse of how the design lists them), into the
///   substrate.
/// - `Total`: the three passes of the part combined incoherently, with the bulk
///   attenuation of the substrate. All passes share the transverse wavevector. A is the
///   fraction of incident power absorbed by the two coatings and the substrate.
///
/// Every material of the design is resolved first, whatever the mode, and one that does
/// not resolve is an error and not Air (see [`tf_design::Design::material`]); so is a
/// material with no real, positive index at a wavelength of the grid.
pub fn spectrum(
    design: &Design,
    wavelengths_nm: &[f64],
    angle_deg: f64,
    mode: EvalMode,
) -> Result<Spectrum, OpticsError> {
    Stacks::new(design, wavelengths_nm)?.at(design, wavelengths_nm, angle_deg, mode)
}

/// First two escaping beams and the power fraction retained per further round
/// trip (Macleod, 5th ed., Eqs. 2.165 and 2.169, pp. 61-63). Rows are s then p.
pub struct PlatePathSpectrum {
    pub rear_return: [Vec<f64>; 2],
    pub direct_transmission: [Vec<f64>; 2],
    pub round_trip: [Vec<f64>; 2],
}

impl PlatePathSpectrum {
    fn new(count: usize) -> Self {
        let rows = || std::array::from_fn(|_| Vec::with_capacity(count));
        Self {
            rear_return: rows(),
            direct_transmission: rows(),
            round_trip: rows(),
        }
    }

    fn push(&mut self, s: Plate, p: Plate) {
        for (index, plate) in [s, p].iter().enumerate() {
            let (rear, direct) = plate.first_paths();
            self.rear_return[index].push(rear);
            self.direct_transmission[index].push(direct);
            self.round_trip[index].push(plate.round_trip);
        }
    }
}

/// Trace each collimated incident ray through both coatings and the substrate.
/// The returned beams exclude the initial reflection and later internal returns.
pub fn first_plate_paths(
    design: &Design,
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
) -> Result<Vec<PlatePathSpectrum>, OpticsError> {
    let stacks = Stacks::new(design, wavelengths_nm)?;
    angles_deg
        .iter()
        .map(|&theta| {
            let mut paths = PlatePathSpectrum::new(wavelengths_nm.len());
            stacks.visit_plates(design, wavelengths_nm, theta, |s, p| {
                paths.push(s, p);
            })?;
            Ok(paths)
        })
        .collect()
}

/// The index of every medium and layer of a design over a wavelength grid, each
/// material's row made once however many layers use it.
pub(crate) struct Stacks {
    incident: Vec<Complex64>,
    substrate: Vec<Complex64>,
    exit: Vec<Complex64>,
    /// Layers with a positive thickness, in the order of the design's list.
    front: Vec<GridLayer>,
    back: Vec<GridLayer>,
}

/// n + ik of the materials of a design on a wavelength grid, made on first use.
struct IndexRows<'a> {
    design: &'a Design,
    wavelengths_nm: &'a [f64],
    made: HashMap<String, Vec<Complex64>>,
}

impl IndexRows<'_> {
    fn of(&mut self, id: &str) -> Result<Vec<Complex64>, OpticsError> {
        if let Some(known) = self.made.get(id) {
            return Ok(known.clone());
        }
        let row = self.design.material(id)?.index_grid(self.wavelengths_nm);
        self.made.insert(id.to_string(), row.clone());
        Ok(row)
    }

    fn layers(&mut self, list: &[tf_design::Layer]) -> Result<Vec<GridLayer>, OpticsError> {
        list.iter()
            .filter(|layer| layer.is_present())
            .map(|layer| {
                Ok(GridLayer {
                    index: self.of(layer.material.as_deref().unwrap_or(""))?,
                    thickness_nm: layer.thickness_nm(),
                })
            })
            .collect()
    }
}

impl Stacks {
    pub(crate) fn new(design: &Design, wavelengths_nm: &[f64]) -> Result<Stacks, OpticsError> {
        let mut rows = IndexRows {
            design,
            wavelengths_nm,
            made: HashMap::new(),
        };
        Self::from_rows(&mut rows)
    }

    fn from_rows(rows: &mut IndexRows<'_>) -> Result<Self, OpticsError> {
        let design = rows.design;
        Ok(Stacks {
            incident: rows.of(design.incident_medium())?,
            substrate: rows.of(&design.substrate.material)?,
            exit: rows.of(design.exit_medium())?,
            front: rows.layers(&design.front_layers)?,
            back: rows.layers(&design.back_layers)?,
        })
    }

    /// R, T and A of the stacks at one angle, for one of the three evaluations of
    /// [`EvalMode`]: what [`spectrum`] gives, without making the index rows again.
    pub(crate) fn at(
        &self,
        design: &Design,
        wavelengths_nm: &[f64],
        angle_deg: f64,
        mode: EvalMode,
    ) -> Result<Spectrum, OpticsError> {
        match mode {
            EvalMode::Front => Ok(tmmcore::spectrum(
                wavelengths_nm,
                &[angle_deg],
                &self.front_pass(),
            )?),
            EvalMode::Back => Ok(tmmcore::spectrum(
                wavelengths_nm,
                &[angle_deg],
                &self.back_pass(),
            )?),
            EvalMode::Total => self.total(design, wavelengths_nm, angle_deg),
        }
    }

    /// The front coating as light arrives at it: incident medium, front layers,
    /// substrate.
    fn front_pass(&self) -> GridStack {
        GridStack {
            incident: self.incident.clone(),
            substrate: self.substrate.clone(),
            layers: self.front.clone(),
        }
    }

    /// The back coating as light arrives at it from the exit medium: the layers
    /// are taken from the exit side.
    fn back_pass(&self) -> GridStack {
        GridStack {
            incident: self.exit.clone(),
            substrate: self.substrate.clone(),
            layers: self.back.iter().rev().cloned().collect(),
        }
    }

    fn total(
        &self,
        design: &Design,
        wavelengths_nm: &[f64],
        angle_deg: f64,
    ) -> Result<Spectrum, OpticsError> {
        let mut out = empty_spectrum(wavelengths_nm.len());
        self.visit_plates(design, wavelengths_nm, angle_deg, |s, p| {
            push_plates(&mut out, s, p)
        })?;
        Ok(out)
    }

    fn visit_plates(
        &self,
        design: &Design,
        wavelengths_nm: &[f64],
        angle_deg: f64,
        visit: impl FnMut(Plate, Plate),
    ) -> Result<(), OpticsError> {
        let forward = tmmcore::spectrum(wavelengths_nm, &[angle_deg], &self.front_pass())?;
        let slabs = self.slabs(design, wavelengths_nm, angle_deg);
        let reverse = internal_spectrum(wavelengths_nm, &slabs, &self.reverse_pass())?;
        let back = internal_spectrum(wavelengths_nm, &slabs, &self.inner_back_pass())?;
        visit_spectra(&slabs, &forward, &reverse, &back, visit);
        Ok(())
    }

    fn slabs(&self, design: &Design, wavelengths_nm: &[f64], angle_deg: f64) -> Vec<SubstratePass> {
        wavelengths_nm
            .iter()
            .enumerate()
            .map(|(i, &lambda)| {
                SubstratePass::new(
                    self.incident[i],
                    self.substrate[i],
                    angle_deg,
                    design.substrate_thickness_mm(),
                    lambda,
                )
            })
            .collect()
    }

    fn reverse_pass(&self) -> GridStack {
        GridStack {
            incident: self.substrate.clone(),
            substrate: self.incident.clone(),
            layers: self.front.iter().rev().cloned().collect(),
        }
    }

    fn inner_back_pass(&self) -> GridStack {
        GridStack {
            incident: self.substrate.clone(),
            substrate: self.exit.clone(),
            layers: self.back.clone(),
        }
    }
}

fn empty_spectrum(len: usize) -> Spectrum {
    Spectrum {
        s: empty(len),
        p: empty(len),
    }
}

fn push_plates(out: &mut Spectrum, s: Plate, p: Plate) {
    for (side, plate) in [(&mut out.s, s), (&mut out.p, p)] {
        let powers = plate.powers();
        side.reflectance.push(powers.reflectance);
        side.transmittance.push(powers.transmittance);
        side.absorptance.push(powers.absorptance);
    }
}

fn visit_spectra(
    slabs: &[SubstratePass],
    forward: &Spectrum,
    reverse: &Spectrum,
    back: &Spectrum,
    mut visit: impl FnMut(Plate, Plate),
) {
    for (i, slab) in slabs.iter().enumerate() {
        let pass = |from: &PolarizedSpectrum| Rta {
            reflectance: from.reflectance[i],
            transmittance: from.transmittance[i],
            absorptance: from.absorptance[i],
        };
        visit(
            slab.plate(pass(&forward.s), pass(&reverse.s), pass(&back.s)),
            slab.plate(pass(&forward.p), pass(&reverse.p), pass(&back.p)),
        );
    }
}

fn internal_spectrum(
    wavelengths: &[f64],
    slabs: &[SubstratePass],
    grid: &GridStack,
) -> Result<Spectrum, OpticsError> {
    let angles: Vec<_> = slabs
        .iter()
        .map(|slab| slab.angle().unwrap_or(0.0))
        .collect();
    let mut out = tmmcore::spectrum(wavelengths, &angles, grid)?;
    for (i, slab) in slabs
        .iter()
        .enumerate()
        .filter(|(_, s)| s.angle().is_none())
    {
        let layers: Vec<_> = grid
            .layers
            .iter()
            .map(|l| Layer {
                index: l.index[i],
                thickness_nm: l.thickness_nm,
            })
            .collect();
        let stack = Stack {
            incident: grid.incident[i],
            substrate: grid.substrate[i],
            layers: &layers,
        };
        for (pol, side) in [(Polarization::S, &mut out.s), (Polarization::P, &mut out.p)] {
            let rta = slab.surface(wavelengths[i], pol, &stack)?;
            side.reflectance[i] = rta.reflectance;
            side.transmittance[i] = rta.transmittance;
            side.absorptance[i] = rta.absorptance;
        }
    }
    Ok(out)
}

fn empty(capacity: usize) -> PolarizedSpectrum {
    PolarizedSpectrum {
        reflectance: Vec::with_capacity(capacity),
        transmittance: Vec::with_capacity(capacity),
        absorptance: Vec::with_capacity(capacity),
    }
}
