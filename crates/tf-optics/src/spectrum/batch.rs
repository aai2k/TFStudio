use super::{OpticsError, PlatePathSpectrum, Stacks, internal_spectrum, visit_spectra};
use num_complex::Complex64;
use std::rc::Rc;
use tf_design::Design;
use tmmcore::{GridStack, Spectrum};

struct SolvedPass {
    grid: GridStack,
    // Internal incidence depends on the exterior. Thickness also matters when
    // attenuation underflows and SubstratePass::angle skips an evanescent return.
    exterior_and_thickness_mm: Option<(Vec<Complex64>, f64)>,
    spectra: Rc<[Spectrum]>,
}

/// Collimated face and plate spectra on one fixed wavelength and angle grid.
/// Only identical resolved stacks with the same incident rays share a solution.
/// The batch belongs to a single request, including its material definitions.
pub struct CollimatedBatch<'a> {
    wavelengths_nm: &'a [f64],
    angles_deg: &'a [f64],
    solved: Vec<SolvedPass>,
}

impl<'a> CollimatedBatch<'a> {
    pub fn new(wavelengths_nm: &'a [f64], angles_deg: &'a [f64]) -> Self {
        Self {
            wavelengths_nm,
            angles_deg,
            solved: Vec::new(),
        }
    }

    fn solve(
        &mut self,
        grid: GridStack,
        exterior_and_thickness_mm: Option<(Vec<Complex64>, f64)>,
        at: impl Fn(usize, f64, &GridStack) -> Result<Spectrum, OpticsError>,
    ) -> Result<Rc<[Spectrum]>, OpticsError> {
        if let Some(pass) = self
            .solved
            .iter()
            .find(|p| p.exterior_and_thickness_mm == exterior_and_thickness_mm && p.grid == grid)
        {
            return Ok(pass.spectra.clone());
        }
        let spectra: Rc<[Spectrum]> = self
            .angles_deg
            .iter()
            .enumerate()
            .map(|(i, &theta)| at(i, theta, &grid))
            .collect::<Result<_, _>>()?;
        self.solved.push(SolvedPass {
            grid,
            exterior_and_thickness_mm,
            spectra: spectra.clone(),
        });
        Ok(spectra)
    }

    fn forward(&mut self, stacks: &Stacks) -> Result<Rc<[Spectrum]>, OpticsError> {
        let grid = self.wavelengths_nm;
        self.solve(stacks.front_pass(), None, |_, theta, pass| {
            Ok(tmmcore::spectrum(grid, &[theta], pass)?)
        })
    }

    /// The front coating alone, at each angle in the incident medium.
    pub fn front(&mut self, design: &Design) -> Result<Rc<[Spectrum]>, OpticsError> {
        self.forward(&Stacks::new(design, self.wavelengths_nm)?)
    }

    /// The same paths as [super::first_plate_paths]. Bulk attenuation is specific
    /// to the current plate thickness even when the surface spectra are shared.
    pub fn plate_paths(&mut self, design: &Design) -> Result<Vec<PlatePathSpectrum>, OpticsError> {
        let grid = self.wavelengths_nm;
        let stacks = Stacks::new(design, grid)?;
        let forward = self.forward(&stacks)?;
        let slabs: Vec<_> = self
            .angles_deg
            .iter()
            .map(|&theta| stacks.slabs(design, grid, theta))
            .collect();
        let internal = |i: usize, _, pass: &GridStack| internal_spectrum(grid, &slabs[i], pass);
        let plate = || Some((stacks.incident.clone(), design.substrate_thickness_mm()));
        let reverse = self.solve(stacks.reverse_pass(), plate(), internal)?;
        let back = self.solve(stacks.inner_back_pass(), plate(), internal)?;
        Ok(slabs
            .iter()
            .enumerate()
            .map(|(i, row)| {
                let mut paths = PlatePathSpectrum::new(grid.len());
                visit_spectra(row, &forward[i], &reverse[i], &back[i], |s, p| {
                    paths.push(s, p)
                });
                paths
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{EvalMode, first_plate_paths, spectrum};
    use serde_json::json;

    fn plate(front: f64, back: f64, incident: &str) -> Design {
        let value = json!({
            "incidentMedium": incident, "exitMedium": "Air", "surfaceMode": "both_independent",
            "substrate": { "material": "builtin:BK7", "thickness": 2.0 },
            "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": front }],
            "backLayers": [{ "id": "b", "material": "builtin:MgF2", "thickness": back }],
        });
        Design::from_json(&value.to_string()).unwrap()
    }

    fn check_plate(batch: &mut CollimatedBatch<'_>, design: &Design) {
        let expected = first_plate_paths(design, batch.wavelengths_nm, batch.angles_deg).unwrap();
        let actual = batch.plate_paths(design).unwrap();
        assert_eq!(actual.len(), expected.len());
        for (row, reference) in actual.iter().zip(expected) {
            assert_eq!(row.rear_return, reference.rear_return);
            assert_eq!(row.direct_transmission, reference.direct_transmission);
            assert_eq!(row.round_trip, reference.round_trip);
        }
    }

    #[test]
    fn both_plate_directions_share_two_outside_and_two_conjugate_solutions() {
        let grid = [390.0, 435.0, 500.0, 595.0, 615.0, 680.0, 780.0];
        let angles = [0.0, 54.0, 89.99];
        let mut batch = CollimatedBatch::new(&grid, &angles);
        let front = plate(100.0, 75.0, "Air");
        let rear = plate(75.0, 100.0, "Air");
        for design in [&front, &rear] {
            let rows = batch.front(design).unwrap();
            for (row, angle) in rows.iter().zip(angles) {
                assert_eq!(
                    *row,
                    spectrum(design, &grid, angle, EvalMode::Front).unwrap()
                );
            }
        }
        check_plate(&mut batch, &front);
        check_plate(&mut batch, &rear);
        assert_eq!(batch.solved.len(), 4);

        // The same rear coating sees a different transverse index in immersion.
        check_plate(&mut batch, &plate(100.0, 75.0, "builtin:SiO2"));
        assert_eq!(batch.solved.len(), 7);
    }
}
