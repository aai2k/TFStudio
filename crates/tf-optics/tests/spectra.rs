//! R, T and A of every design file in the JavaScript app's test corpus against what its
//! Optical Evaluation computes: the front face, the back face and the whole part, in s,
//! p and natural light, at the angles of the corpus.

mod common;

use common::{Worst, data, design_file, relative};
use serde::Deserialize;
use std::collections::BTreeMap;
use tf_design::{Design, DesignError};
use tf_optics::{EvalMode, OpticsError, resolve_eval_mode, spectrum, wavelength_grid};

#[derive(Deserialize)]
struct File {
    designs: Vec<Recorded>,
}

#[derive(Deserialize)]
struct Recorded {
    fixture: String,
    file: String,
    eval_mode: String,
    substrate: RecordedSubstrate,
    front_layers: usize,
    back_layers: usize,
    grid: RecordedGrid,
    angles_deg: Vec<f64>,
    /// Ids of the materials the JavaScript could not resolve, so that it computed nothing.
    blocked: Option<Vec<String>>,
    error: Option<String>,
    wavelengths_nm: Option<Vec<f64>>,
    /// By mode name.
    modes: Option<BTreeMap<String, ByAngle>>,
}

/// Angle in degrees as the JavaScript writes the key, then curve name, then values.
type ByAngle = BTreeMap<String, BTreeMap<String, Vec<f64>>>;

#[derive(Deserialize)]
struct RecordedSubstrate {
    material: String,
    thickness_mm: Option<f64>,
}

#[derive(Deserialize)]
struct RecordedGrid {
    from: f64,
    to: f64,
    step: f64,
}

fn mode_of(name: &str) -> EvalMode {
    EvalMode::from_name(name).unwrap_or_else(|| panic!("mode {name}"))
}

#[test]
fn every_design_reads_as_the_javascript_app_reads_it() {
    let file: File = data("spectra.json");
    assert_eq!(file.designs.len(), 28);
    for rec in &file.designs {
        let design = Design::read(&design_file(&rec.file)).unwrap();
        assert_eq!(
            resolve_eval_mode(&design).name(),
            rec.eval_mode,
            "{}",
            rec.fixture
        );
        assert_eq!(design.substrate.material, rec.substrate.material);
        assert_eq!(design.substrate.thickness_mm, rec.substrate.thickness_mm);
        assert_eq!(
            design.front_layers.len(),
            rec.front_layers,
            "{}",
            rec.fixture
        );
        assert_eq!(design.back_layers.len(), rec.back_layers, "{}", rec.fixture);
        assert!(
            rec.error.is_none(),
            "{}: the JavaScript failed",
            rec.fixture
        );
    }
}

#[test]
fn the_materials_the_javascript_cannot_resolve_do_not_resolve_here_either() {
    let file: File = data("spectra.json");
    let mut blocked = 0;
    for rec in &file.designs {
        let design = Design::read(&design_file(&rec.file)).unwrap();
        let grid = wavelength_grid(rec.grid.from, rec.grid.to, rec.grid.step).unwrap();
        for mode in [EvalMode::Front, EvalMode::Back, EvalMode::Total] {
            let result = spectrum(&design, &grid, 0.0, mode);
            if let Some(ids) = &rec.blocked {
                blocked += 1;
                let Err(OpticsError::Design(DesignError::MissingMaterial { id })) = result else {
                    panic!("{} {mode:?}: expected a missing material", rec.fixture);
                };
                assert!(ids.contains(&id), "{}: {id} is not in {ids:?}", rec.fixture);
            } else {
                assert!(
                    result.is_ok(),
                    "{} {mode:?}: {:?}",
                    rec.fixture,
                    result.err()
                );
            }
        }
    }
    assert_eq!(blocked, 2 * 3);
}

#[test]
fn spectra_match_the_javascript_optical_evaluation() {
    // Both sides evaluate the same arithmetic: the kernel's (tmmcore holds its spectra to
    // 1e-13 of the C kernel's, with a few ulp of room for another libm), the
    // materials' (equal to the last bit) and the incoherent sum, which divides by
    // `1 - R' R P^2` and so adds at most a few ulp. Another machine's `sin`, `exp` and
    // `pow` can move a result by that much; the worst difference seen is printed.
    let mut r_err = Worst::new("R, absolute", 1e-13);
    let mut a_err = Worst::new("A, absolute", 1e-13);
    let mut t_abs = Worst::new("T, absolute", 1e-13);
    let mut t_rel = Worst::new("T, relative", 1e-12);

    let file: File = data("spectra.json");
    let mut spectra = 0;
    for rec in &file.designs {
        let Some(modes) = &rec.modes else { continue };
        let design = Design::read(&design_file(&rec.file)).unwrap();
        let grid = wavelength_grid(rec.grid.from, rec.grid.to, rec.grid.step).unwrap();
        assert_eq!(
            Some(&grid),
            rec.wavelengths_nm.as_ref(),
            "{}: the grid",
            rec.fixture
        );
        for (mode_name, by_angle) in modes {
            let mode = mode_of(mode_name);
            assert_eq!(by_angle.len(), rec.angles_deg.len());
            for &angle in &rec.angles_deg {
                let want = &by_angle[&format!("{angle}")];
                let got = spectrum(&design, &grid, angle, mode)
                    .unwrap_or_else(|e| panic!("{} {mode_name} {angle}: {e}", rec.fixture));
                let average = got.average();
                for (curve, ours) in [
                    ("R", &average.reflectance),
                    ("T", &average.transmittance),
                    ("A", &average.absorptance),
                    ("Rs", &got.s.reflectance),
                    ("Ts", &got.s.transmittance),
                    ("As", &got.s.absorptance),
                    ("Rp", &got.p.reflectance),
                    ("Tp", &got.p.transmittance),
                    ("Ap", &got.p.absorptance),
                ] {
                    let reference = &want[curve];
                    assert_eq!(ours.len(), reference.len(), "{}", rec.fixture);
                    for (i, (&x, &y)) in ours.iter().zip(reference).enumerate() {
                        let at = || {
                            format!(
                                "{} {mode_name} {angle} deg {curve} {} nm",
                                rec.fixture, grid[i]
                            )
                        };
                        let abs = (x - y).abs();
                        match curve.as_bytes()[0] {
                            b'R' => r_err.check(abs, at),
                            b'A' => a_err.check(abs, at),
                            _ => {
                                t_abs.check(abs, at);
                                t_rel.check(relative(x, y), at);
                            }
                        }
                    }
                }
                spectra += 1;
            }
        }
    }
    println!("{spectra} spectra, 9 curves each");
    for w in [&r_err, &a_err, &t_abs, &t_rel] {
        w.report();
    }
}
