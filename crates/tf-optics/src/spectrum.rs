use crate::error::OpticsError;
use crate::mode::EvalMode;
use crate::total::{self, Pass, substrate_pass, substrate_ray};
use num_complex::Complex64;
use std::collections::HashMap;
use tf_design::Design;
use tmmcore::{GridLayer, GridStack, PolarizedSpectrum, Spectrum};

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
///   absorption of the substrate (see [`crate::EvalMode::Total`]): the front coating from
///   the incident medium; the front coating from inside the substrate, at the angle the
///   ray has refracted to there; and the back coating from inside the substrate into
///   the exit medium. A is `1 - R - T` of the whole part.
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
        let sin_theta0 = (angle_deg * std::f64::consts::PI / 180.0).sin();
        let rays: Vec<_> = self
            .incident
            .iter()
            .zip(&self.substrate)
            .map(|(n0, ns)| substrate_ray(n0.re, ns.re, sin_theta0))
            .collect();
        let inside_deg: Vec<f64> = rays.iter().map(|ray| ray.angle_deg).collect();

        let forward = tmmcore::spectrum(wavelengths_nm, &[angle_deg], &self.front_pass())?;
        // From inside the substrate: the substrate is the incident medium and the
        // incident medium the exit, with the front layers met in the opposite order.
        let reverse = tmmcore::spectrum(
            wavelengths_nm,
            &inside_deg,
            &GridStack {
                incident: self.substrate.clone(),
                substrate: self.incident.clone(),
                layers: self.front.iter().rev().cloned().collect(),
            },
        )?;
        // The back layers are listed from the substrate toward the exit medium, the
        // order light meets them leaving the substrate.
        let back = tmmcore::spectrum(
            wavelengths_nm,
            &inside_deg,
            &GridStack {
                incident: self.substrate.clone(),
                substrate: self.exit.clone(),
                layers: self.back.clone(),
            },
        )?;

        let thickness_mm = design.substrate_thickness_mm();
        let mut out = Spectrum {
            s: empty(wavelengths_nm.len()),
            p: empty(wavelengths_nm.len()),
        };
        for (i, &lambda) in wavelengths_nm.iter().enumerate() {
            let bulk = substrate_pass(
                self.substrate[i].im,
                thickness_mm,
                lambda,
                rays[i].cos_theta,
            );
            for (side, f, r, b) in [
                (&mut out.s, &forward.s, &reverse.s, &back.s),
                (&mut out.p, &forward.p, &reverse.p, &back.p),
            ] {
                let pass = |from: &PolarizedSpectrum| Pass {
                    reflectance: from.reflectance[i],
                    transmittance: from.transmittance[i],
                };
                let t = total::total(pass(f), pass(r), pass(b), bulk);
                side.reflectance.push(t.reflectance);
                side.transmittance.push(t.transmittance);
                side.absorptance.push(t.absorptance);
            }
        }
        Ok(out)
    }
}

fn empty(capacity: usize) -> PolarizedSpectrum {
    PolarizedSpectrum {
        reflectance: Vec::with_capacity(capacity),
        transmittance: Vec::with_capacity(capacity),
        absorptance: Vec::with_capacity(capacity),
    }
}
