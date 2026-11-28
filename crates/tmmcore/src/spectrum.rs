use crate::error::{Location, TmmError};
use crate::lanes::{self, Chunk};
use crate::stack::{check_index, check_thickness, solve};
use crate::{Coefficients, Polarization};
use num_complex::Complex64;

/// A layer whose index is given at every wavelength of a grid.
#[derive(Clone, Debug, PartialEq)]
pub struct GridLayer {
    /// `n + ik` at each wavelength, in the order of the grid.
    pub index: Vec<Complex64>,
    /// Physical thickness in nm; see [`crate::Layer::thickness_nm`].
    pub thickness_nm: f64,
}

/// A stack over a wavelength grid: each medium's index per wavelength.
#[derive(Clone, Debug, PartialEq)]
pub struct GridStack {
    pub incident: Vec<Complex64>,
    pub substrate: Vec<Complex64>,
    /// From the incident side toward the substrate.
    pub layers: Vec<GridLayer>,
}

/// R, T and A at every wavelength of a grid, in the order of the grid.
#[derive(Clone, Debug, PartialEq)]
pub struct PolarizedSpectrum {
    pub reflectance: Vec<f64>,
    pub transmittance: Vec<f64>,
    pub absorptance: Vec<f64>,
}

/// R, T and A in s and p over a wavelength grid.
#[derive(Clone, Debug, PartialEq)]
pub struct Spectrum {
    pub s: PolarizedSpectrum,
    pub p: PolarizedSpectrum,
}

impl Spectrum {
    /// Unpolarized light: the mean of s and p, entry by entry.
    pub fn average(&self) -> PolarizedSpectrum {
        let mean = |s: &[f64], p: &[f64]| s.iter().zip(p).map(|(s, p)| (s + p) / 2.0).collect();
        PolarizedSpectrum {
            reflectance: mean(&self.s.reflectance, &self.p.reflectance),
            transmittance: mean(&self.s.transmittance, &self.p.transmittance),
            absorptance: mean(&self.s.absorptance, &self.p.absorptance),
        }
    }
}

fn check_length(what: &'static str, expected: usize, found: usize) -> Result<(), TmmError> {
    if expected == found {
        Ok(())
    } else {
        Err(TmmError::GridLength {
            what,
            expected,
            found,
        })
    }
}

/// R, T and A of `stack` in s and p at every wavelength of `wavelengths_nm`.
///
/// `angles_deg` holds one angle for the whole grid, or one per wavelength; the
/// angle is from the normal, in degrees. Every index list of `stack` has one entry
/// per wavelength. The same inputs one wavelength at a time through
/// [`crate::coefficients`] give the same numbers.
pub fn spectrum(
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
    stack: &GridStack,
) -> Result<Spectrum, TmmError> {
    validate_grid(wavelengths_nm, angles_deg, stack)?;
    let n = wavelengths_nm.len();
    let blank = || PolarizedSpectrum {
        reflectance: Vec::with_capacity(n),
        transmittance: Vec::with_capacity(n),
        absorptance: Vec::with_capacity(n),
    };
    let mut out = Spectrum {
        s: blank(),
        p: blank(),
    };
    let push = |side: &mut PolarizedSpectrum, c: &Coefficients| {
        side.reflectance.push(c.rta.reflectance);
        side.transmittance.push(c.rta.transmittance);
        side.absorptance.push(c.rta.absorptance);
    };
    let mut i = 0;
    while i < n {
        let chunk = Chunk {
            wavelengths_nm,
            angles_deg,
            stack,
            start: i,
        };
        if let Some(both) = lanes::solve(&chunk) {
            for (s, p) in &both {
                push(&mut out.s, s);
                push(&mut out.p, p);
            }
            i += both.len();
            continue;
        }
        let angle_deg = if angles_deg.len() > 1 {
            angles_deg[i]
        } else {
            angles_deg[0]
        };
        for (pol, side) in [(Polarization::S, &mut out.s), (Polarization::P, &mut out.p)] {
            let layers = stack.layers.iter().map(|l| (l.index[i], l.thickness_nm));
            let c = solve(
                wavelengths_nm[i],
                angle_deg,
                pol,
                stack.incident[i],
                stack.substrate[i],
                layers,
            );
            push(side, &c);
        }
        i += 1;
    }
    Ok(out)
}

/// The checks every grid call makes: list lengths, finite wavelengths, angles and
/// indices, and no infinite thickness.
pub(crate) fn validate_grid(
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
    stack: &GridStack,
) -> Result<(), TmmError> {
    let n = wavelengths_nm.len();
    if angles_deg.len() != 1 {
        check_length("angles", n, angles_deg.len())?;
    }
    check_length("incident medium index", n, stack.incident.len())?;
    check_length("substrate index", n, stack.substrate.len())?;
    for (i, layer) in stack.layers.iter().enumerate() {
        check_length("layer index", n, layer.index.len())?;
        check_thickness(layer.thickness_nm, i)?;
    }

    for i in 0..n {
        let wavelength_nm = wavelengths_nm[i];
        if !(wavelength_nm.is_finite() && wavelength_nm > 0.0) {
            return Err(TmmError::InvalidWavelength(wavelength_nm));
        }
        check_index(stack.incident[i], Location::Incident)?;
        check_index(stack.substrate[i], Location::Substrate)?;
        for (k, layer) in stack.layers.iter().enumerate() {
            check_index(layer.index[i], Location::Layer(k))?;
        }
    }
    for &angle in angles_deg {
        if !angle.is_finite() {
            return Err(TmmError::InvalidAngle(angle));
        }
    }
    Ok(())
}
