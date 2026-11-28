//! The derivatives of R, T and A in the layer thicknesses against central differences of the
//! spectra `spectrum` computes, which share no code with them: for one coating or the whole
//! part, in s and p light, at normal and oblique incidence, on a transparent and on an
//! absorbing substrate.

use tf_design::{Design, Layer};
use tf_optics::{
    EvalMode, PointStacks, Polarization, StackLayer, ThicknessJacobian, spectrum,
    thickness_jacobian_at,
};

fn design(absorbing_substrate: bool) -> Design {
    let mut design = Design::new("jacobian");
    design.front_layers = vec![
        Layer::new("builtin:TiO2", 62.0),
        Layer::new("builtin:SiO2", 97.0),
        Layer::new("builtin:TiO2", 41.0),
        Layer::new("builtin:MgF2", 88.0),
    ];
    design.back_layers = vec![
        Layer::new("builtin:SiO2", 110.0),
        Layer::new("builtin:TiO2", 55.0),
    ];
    if absorbing_substrate {
        design.substrate.material = "builtin:Si".to_string();
        design.substrate.thickness_mm = Some(0.5);
    }
    design
}

fn layers_of(design: &Design, list: &[Layer], wavelength_nm: f64) -> Vec<StackLayer> {
    list.iter()
        .map(|layer| StackLayer {
            index: design
                .material(layer.material.as_deref().unwrap())
                .unwrap()
                .nk(wavelength_nm)
                .complex(),
            thickness_nm: layer.thickness_nm(),
        })
        .collect()
}

fn jacobian(
    design: &Design,
    mode: EvalMode,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
) -> ThicknessJacobian {
    let index = |id: &str| design.material(id).unwrap().nk(wavelength_nm).complex();
    let front = layers_of(design, &design.front_layers, wavelength_nm);
    let back = layers_of(design, &design.back_layers, wavelength_nm);
    thickness_jacobian_at(
        mode,
        wavelength_nm,
        angle_deg,
        polarization,
        &PointStacks {
            incident: index(design.incident_medium()),
            substrate: index(&design.substrate.material),
            exit: index(design.exit_medium()),
            front: &front,
            back: &back,
            substrate_thickness_mm: design.substrate_thickness_mm(),
        },
    )
    .unwrap()
}

/// R, T and A of the spectrum at one wavelength in one polarization.
fn rta(
    design: &Design,
    mode: EvalMode,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
) -> [f64; 3] {
    let s = spectrum(design, &[wavelength_nm], angle_deg, mode).unwrap();
    let side = match polarization {
        Polarization::S => &s.s,
        Polarization::P => &s.p,
    };
    [
        side.reflectance[0],
        side.transmittance[0],
        side.absorptance[0],
    ]
}

#[test]
fn the_derivatives_are_the_central_differences_of_the_spectrum() {
    let step = 1e-3;
    let mut worst: f64 = 0.0;
    let mut compared = 0;
    for absorbing in [false, true] {
        let base = design(absorbing);
        for mode in [EvalMode::Front, EvalMode::Back, EvalMode::Total] {
            for angle_deg in [0.0, 35.0] {
                for polarization in [Polarization::S, Polarization::P] {
                    for wavelength_nm in [480.0, 633.0, 1000.0] {
                        let at = jacobian(&base, mode, wavelength_nm, angle_deg, polarization);
                        let value = rta(&base, mode, wavelength_nm, angle_deg, polarization);
                        assert!((at.reflectance - value[0]).abs() < 1e-12);
                        assert!((at.transmittance - value[1]).abs() < 1e-12);
                        assert!((at.absorptance - value[2]).abs() < 1e-12);
                        let mut check = |back_side: bool, index: usize| {
                            let mut plus = base.clone();
                            let mut minus = base.clone();
                            let (p, m) = if back_side {
                                (&mut plus.back_layers, &mut minus.back_layers)
                            } else {
                                (&mut plus.front_layers, &mut minus.front_layers)
                            };
                            let t = p[index].thickness_nm();
                            p[index].thickness_nm = Some(t + step);
                            m[index].thickness_nm = Some(t - step);
                            let up = rta(&plus, mode, wavelength_nm, angle_deg, polarization);
                            let down = rta(&minus, mode, wavelength_nm, angle_deg, polarization);
                            let side = if back_side { &at.back } else { &at.front };
                            let got = [
                                side.d_reflectance[index],
                                side.d_transmittance[index],
                                side.d_absorptance[index],
                            ];
                            for c in 0..3 {
                                let want = (up[c] - down[c]) / (2.0 * step);
                                // A central difference over 2e-3 nm is off by about 1e-9 of the
                                // slope (its truncation, step squared times the third
                                // derivative), and rounding adds 1e-13 per nm; slopes under
                                // 1e-3 per nm are compared absolutely.
                                let miss = (got[c] - want).abs() / want.abs().max(1e-3);
                                assert!(
                                    miss < 1e-7,
                                    "{mode:?} {absorbing} {angle_deg} {polarization:?} \
                                     {wavelength_nm} layer {index} back {back_side} channel {c}: \
                                     {} against {}",
                                    got[c],
                                    want
                                );
                                worst = worst.max(miss);
                                compared += 1;
                            }
                        };
                        if mode != EvalMode::Back {
                            for i in 0..base.front_layers.len() {
                                check(false, i);
                            }
                        }
                        if mode != EvalMode::Front {
                            for i in 0..base.back_layers.len() {
                                check(true, i);
                            }
                        }
                    }
                }
            }
        }
    }
    println!("  {compared} derivatives, worst relative miss {worst:.1e}");
    // 2 substrates, 2 angles, 2 polarizations and 3 wavelengths make 24 points; the three modes
    // hold 4, 2 and 6 layers between them, each with 3 derivatives.
    assert_eq!(compared, 24 * 12 * 3);
}

#[test]
fn a_mode_leaves_out_the_coating_it_does_not_contain() {
    let base = design(false);
    let front = jacobian(&base, EvalMode::Front, 550.0, 0.0, Polarization::S);
    assert_eq!(front.front.d_reflectance.len(), 4);
    assert!(front.back.d_reflectance.is_empty());
    let back = jacobian(&base, EvalMode::Back, 550.0, 0.0, Polarization::S);
    assert!(back.front.d_reflectance.is_empty());
    assert_eq!(back.back.d_reflectance.len(), 2);
    let total = jacobian(&base, EvalMode::Total, 550.0, 0.0, Polarization::S);
    assert_eq!(total.front.d_reflectance.len(), 4);
    assert_eq!(total.back.d_reflectance.len(), 2);
}
