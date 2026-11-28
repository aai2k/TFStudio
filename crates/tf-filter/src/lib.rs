//! Design of narrow band-pass and WDM filters from a specification (Macleod, Thin-Film Optical
//! Filters, 5th ed., section 8.2; Tikhonravov and Trubetskov, Appl. Opt. 41, 3176 (2002)).
//!
//! Three ideas make the design near-final at once:
//!
//! 1. Embedded design. Steps 1 to 5 design the filter as if the incident medium had the index of
//!    the substrate, which removes the air and first-layer Fresnel mismatch, so the multi-cavity
//!    Fabry-Perot prototype is already a clean flat-top.
//! 2. Global integer search (step 5): a discrete minimisation of the embedded merit over the layer
//!    count of each mirror and the order of each spacer.
//! 3. A coat last (step 6): only at the end is the real incident medium introduced, matched with a
//!    one- or two-layer coat solved in closed form.
//!
//! Wavelengths and thicknesses in nm, angles in degrees, transmittance as a fraction of 1 unless a
//! name says percent. All arithmetic is `f64`.

mod adjust;
mod error;
mod family;
mod materials;
mod merit;
mod prototype;
mod reference;
mod search;
mod spectrum;
mod target;
mod tilt;
mod wizard;

pub use adjust::{AdjustRequest, Adjusted, ArMode, adjust_to_incident_medium};
pub use error::FilterError;
pub use family::{
    Cavities, FamilyRequest, FamilyRow, MIRROR_MAX, MIRROR_MIN, ORDER_MAX, ORDER_MIN,
    WIDTH_CONSTANT, build_prototype_family, recommend_cavities,
};
pub use materials::{Materials, Media, Tag};
pub use merit::{MeritParts, merit_parts};
pub use prototype::{
    Layer, Position, Role, apply_symmetry, build_layers, coupled_mirrors, coupling_order, js_round,
    layer_count, positions, qw_thickness, structure_thickness,
};
pub use reference::design_reference;
pub use search::{Candidate, SearchRequest, global_integer_search};
pub use spectrum::{embedded_t, incident_t, transmittance};
pub use target::{Band, Point, Pol, Target, TargetRequest, build_target, ideal_curve, target_span};
pub use tilt::{
    Band as BandCentre, BandRequest, angle_window_low, band_centre_at_angle, cos_inside,
    embedded_angle_deg, invariant_of,
};
pub use wizard::{
    Built, Params, Plot, Search, View, build, build_filter, candidate_json, curve,
    prototype_candidate, search, setup,
};
