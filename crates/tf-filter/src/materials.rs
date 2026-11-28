//! The four media a filter is designed with: the two coating materials, the substrate and the
//! incident medium, resolved once and read at a wavelength.

use crate::error::FilterError;
use num_complex::Complex64;
use std::borrow::Cow;
use tf_design::Design;
use tf_materials::Material;

/// Which coating material a layer is made of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tag {
    H,
    L,
}

/// The materials of a filter design.
pub struct Materials {
    h: Cow<'static, Material>,
    l: Cow<'static, Material>,
    substrate: Cow<'static, Material>,
    incident: Cow<'static, Material>,
}

fn index(material: &Material, wavelength_nm: f64) -> Complex64 {
    let nk = material.nk(wavelength_nm);
    Complex64::new(nk.n, nk.k)
}

impl Materials {
    /// The materials `h`, `l`, `substrate` and `incident` name, resolved in `design` (which
    /// carries the definitions of any that are not in a catalog).
    ///
    /// # Errors
    /// An id that resolves to no material.
    pub fn resolve(
        design: &Design,
        h: &str,
        l: &str,
        substrate: &str,
        incident: &str,
    ) -> Result<Materials, FilterError> {
        Ok(Materials {
            h: design.material(h)?,
            l: design.material(l)?,
            substrate: design.material(substrate)?,
            incident: design.material(incident)?,
        })
    }

    pub fn h(&self, wavelength_nm: f64) -> Complex64 {
        index(&self.h, wavelength_nm)
    }

    pub fn l(&self, wavelength_nm: f64) -> Complex64 {
        index(&self.l, wavelength_nm)
    }

    pub fn substrate(&self, wavelength_nm: f64) -> Complex64 {
        index(&self.substrate, wavelength_nm)
    }

    pub fn incident(&self, wavelength_nm: f64) -> Complex64 {
        index(&self.incident, wavelength_nm)
    }

    pub fn of(&self, tag: Tag, wavelength_nm: f64) -> Complex64 {
        match tag {
            Tag::H => self.h(wavelength_nm),
            Tag::L => self.l(wavelength_nm),
        }
    }

    /// Whether a material has a real, positive index at the wavelength.
    pub fn has_index(material: &Material, wavelength_nm: f64) -> bool {
        let n = material.nk(wavelength_nm).n;
        n.is_finite() && n > 0.0
    }

    /// The first of H, L, the substrate and the incident medium that has no index at
    /// `wavelength_nm`, named by its position in that list: `h`, `l`, `substrate`, `incident`.
    pub fn without_index(&self, wavelength_nm: f64) -> Option<&'static str> {
        [
            ("h", &self.h),
            ("l", &self.l),
            ("substrate", &self.substrate),
            ("incident", &self.incident),
        ]
        .into_iter()
        .find(|(_, material)| !Materials::has_index(material, wavelength_nm))
        .map(|(name, _)| name)
    }

    /// Whether H and L absorb nothing at the wavelength (k of either above 1e-5 says they do).
    pub fn lossless(&self, wavelength_nm: f64) -> bool {
        !(self.h(wavelength_nm).im > 1e-5 || self.l(wavelength_nm).im > 1e-5)
    }
}

/// The media a transmittance is read between: the incident medium and the substrate, with the two
/// coating materials the layers are made of.
#[derive(Clone, Copy)]
pub struct Media<'a> {
    pub materials: &'a Materials,
    /// The substrate on both sides, which is how steps 1 to 5 of the design are worked.
    pub embedded: bool,
}

impl<'a> Media<'a> {
    pub fn embedded(materials: &'a Materials) -> Media<'a> {
        Media {
            materials,
            embedded: true,
        }
    }

    pub fn in_incident(materials: &'a Materials) -> Media<'a> {
        Media {
            materials,
            embedded: false,
        }
    }

    pub fn incident(&self, wavelength_nm: f64) -> Complex64 {
        if self.embedded {
            self.materials.substrate(wavelength_nm)
        } else {
            self.materials.incident(wavelength_nm)
        }
    }
}
