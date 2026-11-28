//! Colorimetry of a spectral response: tristimulus values under a CIE standard observer
//! and illuminant, the colour spaces built on them (xyY, u'v', CIELAB, CIELUV, Hunter
//! Lab), dominant wavelength and excitation purity, correlated colour temperature and
//! Duv, an sRGB swatch, and colour differences (ΔE*ab, CIEDE2000).
//!
//! Wavelengths are in nm. A response is a reflectance or transmittance as a fraction,
//! on an ascending grid; it is integrated over 380 to 780 nm. Sources: CIE 15:2004 for
//! the observers, illuminants and spaces, Macleod, *Thin-Film Optical Filters*, 5th ed.,
//! section 12.2 for the tristimulus integrals and the dominant wavelength, Ohno,
//! LEUKOS 10, 47 (2014) for the correlated colour temperature, Sharma, Wu and Dalal,
//! Color Res. Appl. 30, 21 (2005) for CIEDE2000.

mod cct;
mod delta_e;
mod locus;
mod report;
mod spaces;
mod srgb;
mod tables;
mod weighting;

pub use cct::{Cct, CctSlopes, correlated_color_temperature, correlated_color_temperature_slopes};
pub use delta_e::{LabDifference, ciede2000, lab_difference};
pub use locus::{
    Dominant, DominantSlopes, LocusPoint, RayHit, dominant_wavelength, dominant_wavelength_slopes,
    locus_ray_hit, planckian_xyz, spectrum_locus,
};
pub use report::{ColorReport, color_report};
pub use spaces::{
    HunterLab, Lab, Luv, Uv1960, UvPrime, Xy, Xyz, chromaticity_xy, hunter_lab, lab, luv,
    tristimulus, tristimulus_weights, uv_1960, uv_prime, white_point, xy_to_xyz,
};
pub use srgb::xyz_to_srgb;
pub use tables::{Illuminant, Observer, PLANCK_C2, RANGE_NM};
pub use weighting::{
    PHOTOPIC_RANGE_NM, SOLAR_RANGE_NM, blackbody_spd, illuminant_spd, photopic_v, solar_irradiance,
};
