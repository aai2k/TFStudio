//! What a design does to light: reflectance, transmittance and absorptance of one
//! coated face and of the whole part with its substrate, over a wavelength grid.
//!
//! [`spectrum`] gives R, T and A of a [`tf_design::Design`] in s and p light at one
//! angle of incidence. The tests in `tests/` compare these spectra with the JavaScript app.
//!
//! # Conventions
//!
//! - Wavelengths in nm, angles from the normal in degrees, R, T and A as fractions.
//! - The coherent passes are `tmmcore`'s, in its conventions (index `n + ik`, time
//!   factor `exp(-iwt)`); its crate documentation states them.
//! - The substrate is thick, so the beams inside it add in irradiance. The front and
//!   the back coating are coherent stacks. Bulk attenuation follows the imaginary part of the
//!   normal wavevector. Absorptance is the net power lost between the exterior surfaces.
//!
//! [`PhaseEvaluator`] and [`delay_spectrum`] give the phase, group delay, GDD and TOD
//! of a design, as the Group Delay window does; they read materials through their
//! derivatives with respect to angular frequency ([`index_jet`]).
//!
//! [`slab_spectrum`] gives the phase, group delay and dispersion of a slab of one bulk
//! material, as the Material Dispersion window does.
//!
//! [`design_field`] gives the electric field through one coating, as the Electric Field
//! window does.
//!
//! [`admittance_loci`] gives the admittance diagram of one coating, as the Admittance
//! Diagram window does, and [`ellipsometry_spectrum`] and [`ellipsometry_angles`] its Psi
//! and Delta, as the Ellipsometry window does.
//!
//! [`thickness_jacobian_at`] gives the derivatives of R, T and A in every layer thickness at
//! one wavelength, angle and polarization, for a coating or the whole part, which the merit
//! function's Jacobian is built from.
//!
//! [`spectrum_in_cone`] gives the spectra averaged over a design's cone of incidence angles,
//! the way the Optical Evaluation window does ([`cone`]).
//!
//! All arithmetic is `f64`.

mod admittance;
mod antireflection_limit;
mod tilted_admittances;
pub mod cone;
pub mod pulse;
mod delays;
mod dispersion;
mod ellipsometry;
mod embedded;
mod error;
mod field;
mod grid;
mod jacobian;
mod material_dispersion;
mod mode;
mod needle;
mod phase;
mod chip;
mod spectrum;
mod workers;
pub mod total;

pub use admittance::{
    AdmittanceSide, Locus, LocusArc, LocusMarks, LocusPlane, LocusPolarization, admittance_loci,
    reflection_coefficient, sample_arc,
};
pub use antireflection_limit::{ArLimitEstimate, ArLimitRow, ArLimitSettings, antireflection_limit};
pub use tilted_admittances::tilted_admittances;
pub use delays::{
    DelaySpectrum, InvalidPoint, KnotSample, chromatic_dispersion_coefficient, delay_spectrum, delay_wavelengths,
    delay_wavelengths_with_samples, uniform_delay_spectrum, unwrapped_phase_rad,
};
pub use dispersion::{IndexJet, index_jet};
pub use ellipsometry::{
    DeltaConvention, Ellipsometry, EllipsometrySide, MAX_SWEEP_ANGLE_DEG, angle_sweep,
    ellipsometry_angles, ellipsometry_spectrum, psi_delta, unwrap_delta_degrees,
};
pub use error::OpticsError;
pub use field::{
    DesignField, FIELD_SAMPLES_PER_LAYER, FieldLayer, FieldPolarization, FieldSide, design_field,
};
pub use grid::{
    COATING_BATCH_SAMPLES, wavelength_grid, wavelength_grid_up_to, wavenumber_grid, with_coating_grid,
};
pub use jacobian::{Derivatives, PointStacks, ThicknessJacobian, thickness_jacobian_at};
pub use material_dispersion::{
    SlabKnot, SlabPoint, SlabRefusal, SlabSpectrum, SlabValues, slab_point, slab_spectrum,
};
pub use mode::{EvalMode, resolve_eval_mode};
pub use chip::{ChipReading, ChipSignal, GrowingChip, chip_signal};
pub use needle::{NeedleDerivatives, NeedleSites, needle_scan_at};
pub use phase::{
    Coefficient, ModelEntry, PhaseEvaluator, PhasePoint, PhaseSide, PhaseValues, PolarizationChoice,
};
pub use spectrum::{CollimatedBatch, PlatePathSpectrum, PlateTrials, first_plate_paths, spectrum};
pub use workers::Workers;
pub use tf_materials::KnotSide;
pub use tmmcore::{FieldProfile, Layer as StackLayer, Polarization, PolarizedSpectrum, Spectrum};
