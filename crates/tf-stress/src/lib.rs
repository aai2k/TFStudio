//! Stress in the films of a coating and what it does to the substrate: the stress each film
//! carries, the strain energy stored in it, the factors for cracking and delamination, the bow of
//! the part and the shear at the edge of the coating.
//!
//! SI throughout: stress in Pa, force per unit width in N/m, lengths in m, energy per unit area in
//! J/m^2, temperatures in degrees C. Tensile stress is positive. A constant a material does not
//! state is none, and every quantity that needs it is none with it, so a blank is never a silent
//! zero.
//!
//! Sources: E. Klokholm, IBM J. Res. Dev. 31, 585 (1987); E. Suhir, J. Appl. Phys. 88, 2363
//! (2000); C. A. Klein, J. Appl. Phys. 88, 5487 (2000) and Opt. Eng. 40, 1115 (2001); the
//! Essential Macleod manual, pp. 231 to 234, for the temperature bookkeeping.

mod analysis;
pub mod bending;
pub mod energy;
pub mod film;

pub use analysis::{Sides, analyze, counted_sides};
