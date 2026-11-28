//! The needle scan of a coating against what putting a thin layer in does. The derivative of R, T
//! and A in the thickness of a needle at a gap or inside a layer is compared with the difference
//! of the spectrum of the design with a needle of 1e-6 nm put in, which shares no code with it.
//! Checked for one coating lit from either side and for the whole part, a needle in the front or
//! the back coating and a symmetric design.

use num_complex::Complex64;
use tf_design::{Design, Layer, Side, mirror_layers};
use tf_optics::{
    EvalMode, NeedleSites, PointStacks, Polarization, StackLayer, needle_scan_at, spectrum,
};

const WAVELENGTH_NM: f64 = 550.0;
const ANGLE_DEG: f64 = 30.0;
const NEEDLE_NM: f64 = 1e-6;
const FRACTIONS: [f64; 3] = [0.25, 0.5, 0.75];
const CANDIDATES: [&str; 2] = ["MgF2", "Ta2O5"];

fn index(design: &Design, id: &str) -> Complex64 {
    design.material(id).unwrap().nk(WAVELENGTH_NM).complex()
}

fn layers(design: &Design, list: &[Layer]) -> Vec<StackLayer> {
    list.iter()
        .map(|l| StackLayer {
            index: index(design, l.material.as_deref().unwrap()),
            thickness_nm: l.thickness_nm(),
        })
        .collect()
}

fn design(surface_mode: &str) -> Design {
    let mut d = Design::new("needle");
    d.surface_mode = Some(surface_mode.into());
    d.substrate.material = "BK7".into();
    d.front_layers = vec![
        Layer::new("TiO2", 60.0),
        Layer::new("SiO2", 90.0),
        Layer::new("TiO2", 40.0),
    ];
    d.back_layers = if surface_mode == "symmetric" {
        mirror_layers(&d.front_layers)
    } else {
        vec![Layer::new("SiO2", 80.0), Layer::new("MgF2", 100.0)]
    };
    d
}

/// R, T and A of the design in the mode and polarization.
fn rta(design: &Design, mode: EvalMode, pol: Polarization) -> [f64; 3] {
    let s = spectrum(design, &[WAVELENGTH_NM], ANGLE_DEG, mode).unwrap();
    let p = match pol {
        Polarization::S => &s.s,
        Polarization::P => &s.p,
    };
    [p.reflectance[0], p.transmittance[0], p.absorptance[0]]
}

struct Case {
    name: &'static str,
    surface_mode: &'static str,
    mode: EvalMode,
    side: Side,
    symmetric: bool,
}

const CASES: [Case; 5] = [
    Case {
        name: "front coating alone",
        surface_mode: "front_only",
        mode: EvalMode::Front,
        side: Side::Front,
        symmetric: false,
    },
    Case {
        name: "back coating alone",
        surface_mode: "back_only",
        mode: EvalMode::Back,
        side: Side::Back,
        symmetric: false,
    },
    Case {
        name: "whole part, front needle",
        surface_mode: "both_independent",
        mode: EvalMode::Total,
        side: Side::Front,
        symmetric: false,
    },
    Case {
        name: "whole part, back needle",
        surface_mode: "both_independent",
        mode: EvalMode::Total,
        side: Side::Back,
        symmetric: false,
    },
    Case {
        name: "symmetric part",
        surface_mode: "symmetric",
        mode: EvalMode::Total,
        side: Side::Front,
        symmetric: true,
    },
];

#[test]
fn the_derivative_is_the_difference_a_thin_layer_makes() {
    let mut worst = 0.0_f64;
    let mut compared = 0;
    for case in &CASES {
        let design = design(case.surface_mode);
        let incident = index(&design, design.incident_medium());
        let substrate = index(&design, &design.substrate.material);
        let exit = index(&design, design.exit_medium());
        let front = layers(&design, &design.front_layers);
        let back = layers(&design, &design.back_layers);
        let candidates: Vec<Complex64> = CANDIDATES.iter().map(|id| index(&design, id)).collect();
        let n = match case.side {
            Side::Front => front.len(),
            Side::Back => back.len(),
        };
        for pol in [Polarization::S, Polarization::P] {
            let scan = needle_scan_at(
                case.mode,
                WAVELENGTH_NM,
                ANGLE_DEG,
                pol,
                &PointStacks {
                    incident,
                    substrate,
                    exit,
                    front: &front,
                    back: &back,
                    substrate_thickness_mm: design.substrate_thickness_mm(),
                },
                &NeedleSites {
                    side: case.side,
                    symmetric: case.symmetric,
                    candidates: &candidates,
                    fractions: &FRACTIONS,
                },
            )
            .unwrap();
            let base = rta(&design, case.mode, pol);
            assert_eq!(scan.gaps.len(), n + 1, "{}", case.name);
            assert_eq!(scan.intra.len(), n, "{}", case.name);
            for (c, id) in CANDIDATES.iter().enumerate() {
                let mut sites = Vec::new();
                for (pos, row) in scan.gaps.iter().enumerate() {
                    sites.push((
                        format!("gap {pos}"),
                        design.with_needle(case.side, pos, id, NEEDLE_NM),
                        row[c],
                    ));
                }
                for (k, layer) in scan.intra.iter().enumerate() {
                    for (i, &fraction) in FRACTIONS.iter().enumerate() {
                        sites.push((
                            format!("layer {k} at {fraction}"),
                            design.with_needle_inside(case.side, k, fraction, id, NEEDLE_NM),
                            layer[i][c],
                        ));
                    }
                }
                for (site, with, derivative) in sites {
                    let after = rta(&with, case.mode, pol);
                    let got = [
                        derivative.d_reflectance,
                        derivative.d_transmittance,
                        derivative.d_absorptance,
                    ];
                    for q in 0..3 {
                        let difference = (after[q] - base[q]) / NEEDLE_NM;
                        // The difference carries 1e-16 / 1e-6 of rounding and the first-order
                        // error of a needle of 1e-6 nm.
                        let miss = (got[q] - difference).abs();
                        worst = worst.max(miss);
                        assert!(
                            miss < 2e-6 * got[q].abs().max(difference.abs()).max(1e-3),
                            "{} {pol:?} {id} {site} quantity {q}: {} against {difference}",
                            case.name,
                            got[q]
                        );
                        compared += 1;
                    }
                }
            }
        }
    }
    println!("  {compared} derivatives, worst difference {worst:.1e} per nm");
    assert!(compared > 600);
}
