use tf_design::{Design, Layer, SurfaceMode};
use tf_merit::{Channel, Context, Pol, Workers};

fn coating(mode: SurfaceMode) -> Design {
    let mut design = Design::new("Thickness trials");
    design.front_layers = vec![
        Layer::new("builtin:TiO2", 53.0),
        Layer::new("builtin:Ag", 0.0),
        Layer::new("builtin:SiO2", 112.0),
    ];
    design.back_layers = vec![
        Layer::new("builtin:MgF2", 105.0),
        Layer::new("builtin:Cr", 0.0),
        Layer::new("builtin:Ta2O5", 72.0),
    ];
    design.exit_medium = Some("builtin:SiO2".into());
    design.set_surface_mode(mode);
    design
}

fn check_trial(base: &Context, thicknesses_nm: &[f64], wavelengths_nm: &[f64], angle_deg: f64) {
    let trial = base.with_thicknesses(thicknesses_nm);
    let mut design = base.design().clone();
    design.set_variable_thicknesses(thicknesses_nm);
    let fresh = Context::new(&design).unwrap();
    for pol in [Pol::S, Pol::P, Pol::Average] {
        for channel in [Channel::R, Channel::T, Channel::A] {
            let read = |ctx: &Context| {
                ctx.property(wavelengths_nm, angle_deg, pol, channel)
                    .unwrap()
            };
            assert_eq!(
                read(&trial),
                read(&fresh),
                "{pol:?} {channel:?} at {angle_deg}°"
            );
        }
    }
}

#[test]
fn thickness_trials_match_fresh_spectra_as_films_disappear_and_return() {
    // Two full worker chunks and a short tail. Only the second chunk changes.
    let grid: Vec<_> = (0..135).map(|i| 420.0 + 2.0 * f64::from(i)).collect();
    let mut shifted = grid.clone();
    shifted[65] += 0.5;
    for mode in [
        SurfaceMode::FrontOnly,
        SurfaceMode::BackOnly,
        SurfaceMode::BothIndependent,
    ] {
        let base = Context::with_workers(&coating(mode), Workers::for_run(Some(2))).unwrap();
        for d in [
            [45.0, 0.0, 91.0],
            [45.0, 9.0, 91.0],
            [67.0, 3.0, 103.0],
            [0.0, 9.0, 91.0],
            [0.0; 3],
            [45.0, 9.0, 91.0],
        ] {
            check_trial(&base, &d, &grid, 0.0);
            check_trial(&base, &d, &grid, 45.0);
            check_trial(&base, &d, &shifted, 45.0);
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn simultaneous_candidates_keep_their_own_thicknesses() {
    let base = Context::new(&coating(SurfaceMode::FrontOnly)).unwrap();
    let grid: Vec<_> = (415..=685).map(f64::from).collect();
    std::thread::scope(|scope| {
        for i in 1..=4 {
            let base = &base;
            let grid = &grid;
            scope.spawn(move || {
                for j in 0..8 {
                    let d = [65.0, f64::from(i), 90.0 + f64::from(j)];
                    check_trial(base, &d, grid, 37.0);
                }
            });
        }
    });
}
