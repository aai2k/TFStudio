//! The thickness Jacobian, the thickness Hessian and the needle scan against
//! tmmcore's JavaScript, on the stacks of tmmcore's derivative test: an ordinary
//! dielectric stack, opaque metal, an evanescent air gap, a deep Ge/ZnS stack,
//! the exact critical angle and an absorbing incident medium. Then the three grid
//! calls over a dispersive stack with an angle per wavelength.

mod common;

use common::{Worst, complex, data, fraction_of_allowed};
use num_complex::Complex64;
use serde::Deserialize;
use tmmcore::{
    GridLayer, GridStack, Layer, Polarization, Rta, Stack, hessian_spectrum, jacobian_spectrum,
    needle_scan, needle_scan_spectrum, thickness_hessian, thickness_jacobian,
};

#[derive(Deserialize)]
struct File {
    points: Vec<Point>,
    grids: Vec<Grid>,
}

#[derive(Deserialize)]
struct Point {
    name: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    incident: [f64; 2],
    substrate: [f64; 2],
    layers: Vec<RecordedLayer>,
    candidates: Vec<[f64; 2]>,
    fractions: Vec<f64>,
    jacobian: Jacobian,
    hessian: Hessian,
    needle: Needle,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: [f64; 2],
    thickness_nm: f64,
}

#[derive(Deserialize)]
struct Jacobian {
    #[serde(rename = "R")]
    reflectance: f64,
    #[serde(rename = "T")]
    transmittance: f64,
    #[serde(rename = "A")]
    absorptance: f64,
    #[serde(rename = "dR")]
    d_reflectance: Vec<f64>,
    #[serde(rename = "dT")]
    d_transmittance: Vec<f64>,
    #[serde(rename = "dA")]
    d_absorptance: Vec<f64>,
}

#[derive(Deserialize)]
struct Hessian {
    #[serde(rename = "d2R")]
    d2r: Vec<f64>,
    #[serde(rename = "d2T")]
    d2t: Vec<f64>,
    #[serde(rename = "d2A")]
    d2a: Vec<f64>,
}

#[derive(Deserialize)]
struct Needle {
    gaps: Vec<Vec<[f64; 3]>>,
    intra: Vec<Vec<Vec<[f64; 3]>>>,
}

#[derive(Deserialize)]
struct Grid {
    polarization: String,
    wavelengths_nm: Vec<f64>,
    angles_deg: Vec<f64>,
    incident: Vec<[f64; 2]>,
    substrate: Vec<[f64; 2]>,
    layers: Vec<GridRecordedLayer>,
    candidates: Vec<Vec<[f64; 2]>>,
    fractions: Vec<f64>,
    jacobian: GridJacobian,
    hessian: GridHessian,
    needle: GridNeedle,
}

#[derive(Deserialize)]
struct GridRecordedLayer {
    index: Vec<[f64; 2]>,
    thickness_nm: f64,
}

#[derive(Deserialize)]
struct GridJacobian {
    #[serde(rename = "R")]
    reflectance: Vec<f64>,
    #[serde(rename = "T")]
    transmittance: Vec<f64>,
    #[serde(rename = "A")]
    absorptance: Vec<f64>,
    #[serde(rename = "dR")]
    d_reflectance: Vec<f64>,
    #[serde(rename = "dT")]
    d_transmittance: Vec<f64>,
    #[serde(rename = "dA")]
    d_absorptance: Vec<f64>,
}

#[derive(Deserialize)]
struct GridHessian {
    #[serde(rename = "d2R")]
    d2r: Vec<f64>,
    #[serde(rename = "d2T")]
    d2t: Vec<f64>,
    #[serde(rename = "d2A")]
    d2a: Vec<f64>,
}

#[derive(Deserialize)]
struct GridNeedle {
    base: Vec<f64>,
    gaps: Vec<f64>,
    intra: Vec<f64>,
}

fn polarization(name: &str) -> Polarization {
    match name {
        "s" => Polarization::S,
        "p" => Polarization::P,
        other => panic!("polarization {other}"),
    }
}

/// How far a value is from the reference, as a fraction of what is allowed: an
/// absolute part and a part relative to the reference. 1 is the limit.
///
/// Both sides are the same arithmetic on different libm functions (`sin`, `cos`,
/// `cosh`, `sinh`, `exp`, `atan2`), so they differ by round-off, which grows with
/// the number of layers and with the phase of an evanescent one. The limits are
/// several hundred times the worst difference seen on this machine, to leave room
/// for another machine's libm; the absolute part covers derivatives near zero. A derivative of T through a layer held at the
/// phase bound is below 1e-43, where the absolute part sees nothing, so every
/// derivative of T is held relative to T as well (`vs_t`).
const ABSOLUTE: f64 = 1e-13;
const RELATIVE: f64 = 1e-10;

fn fraction(got: f64, reference: f64) -> f64 {
    fraction_of_allowed(got, reference, ABSOLUTE, RELATIVE)
}

/// The same, for a derivative of T taken over T: both divided by T first.
fn fraction_vs_t(got: f64, reference: f64, t: f64) -> f64 {
    if t > 0.0 {
        fraction(got / t, reference / t)
    } else {
        0.0
    }
}

struct Checks {
    value: Worst,
    first: Worst,
    first_vs_t: Worst,
    second: Worst,
    second_vs_t: Worst,
    needle: Worst,
    needle_vs_t: Worst,
    grid: Worst,
    grid_vs_t: Worst,
}

impl Checks {
    fn new() -> Checks {
        let w = |kind| Worst::new(kind, 1.0);
        Checks {
            value: w("R, T, A"),
            first: w("first derivatives"),
            first_vs_t: w("dT over T"),
            second: w("second derivatives"),
            second_vs_t: w("d2T over T"),
            needle: w("needle scan"),
            needle_vs_t: w("needle dT over T"),
            grid: w("grid calls"),
            grid_vs_t: w("grid dT over T"),
        }
    }
}

fn rta_pairs(got: Rta, jacobian: &Jacobian) -> [(f64, f64); 3] {
    [
        (got.reflectance, jacobian.reflectance),
        (got.transmittance, jacobian.transmittance),
        (got.absorptance, jacobian.absorptance),
    ]
}

#[test]
fn points_match_tmmcore() {
    let file: File = data("derivatives.json");
    let mut c = Checks::new();
    for p in &file.points {
        let layers: Vec<Layer> = p
            .layers
            .iter()
            .map(|l| Layer {
                index: complex(l.index),
                thickness_nm: l.thickness_nm,
            })
            .collect();
        let stack = Stack {
            incident: complex(p.incident),
            substrate: complex(p.substrate),
            layers: &layers,
        };
        let pol = polarization(&p.polarization);
        let n = layers.len();
        let at = |what: &str| format!("{}: {what}", p.name);

        let jac = thickness_jacobian(p.wavelength_nm, p.angle_deg, pol, &stack).unwrap();
        for (i, (got, want)) in rta_pairs(jac.rta, &p.jacobian).into_iter().enumerate() {
            c.value
                .check(fraction(got, want), || at(["R", "T", "A"][i]));
        }
        let t = p.jacobian.transmittance;
        for k in 0..n {
            for (name, got, want, is_t) in [
                (
                    "dR",
                    jac.d_reflectance[k],
                    p.jacobian.d_reflectance[k],
                    false,
                ),
                (
                    "dT",
                    jac.d_transmittance[k],
                    p.jacobian.d_transmittance[k],
                    true,
                ),
                (
                    "dA",
                    jac.d_absorptance[k],
                    p.jacobian.d_absorptance[k],
                    false,
                ),
            ] {
                c.first
                    .check(fraction(got, want), || at(&format!("{name}[{k}]")));
                if is_t {
                    c.first_vs_t
                        .check(fraction_vs_t(got, want, t), || at(&format!("{name}[{k}]")));
                }
            }
        }

        let hess = thickness_hessian(p.wavelength_nm, p.angle_deg, pol, &stack).unwrap();
        assert_eq!(
            hess.jacobian, jac,
            "{}: the Hessian's first derivatives",
            p.name
        );
        for at_ij in 0..n * n {
            for (name, got, want, is_t) in [
                (
                    "d2R",
                    hess.d2_reflectance[at_ij],
                    p.hessian.d2r[at_ij],
                    false,
                ),
                (
                    "d2T",
                    hess.d2_transmittance[at_ij],
                    p.hessian.d2t[at_ij],
                    true,
                ),
                (
                    "d2A",
                    hess.d2_absorptance[at_ij],
                    p.hessian.d2a[at_ij],
                    false,
                ),
            ] {
                c.second
                    .check(fraction(got, want), || at(&format!("{name}[{at_ij}]")));
                if is_t {
                    c.second_vs_t.check(fraction_vs_t(got, want, t), || {
                        at(&format!("{name}[{at_ij}]"))
                    });
                }
            }
        }

        let candidates: Vec<Complex64> = p.candidates.iter().map(|&z| complex(z)).collect();
        let scan = needle_scan(
            p.wavelength_nm,
            p.angle_deg,
            pol,
            &stack,
            &candidates,
            &p.fractions,
        )
        .unwrap();
        assert_eq!(scan.rta, jac.rta, "{}: the scan's R, T, A", p.name);
        assert_eq!(scan.gaps.len(), n + 1, "{}: gaps", p.name);
        let mut compare = |got: &tmmcore::RtaDerivative, want: &[f64; 3], what: String| {
            for (i, (g, w)) in [got.d_reflectance, got.d_transmittance, got.d_absorptance]
                .into_iter()
                .zip(want)
                .enumerate()
            {
                c.needle
                    .check(fraction(g, *w), || at(&format!("{what} q{i}")));
                if i == 1 {
                    c.needle_vs_t
                        .check(fraction_vs_t(g, *w, t), || at(&format!("{what} dT")));
                }
            }
        };
        for (pos, row) in p.needle.gaps.iter().enumerate() {
            assert_eq!(scan.gaps[pos].len(), row.len(), "{}: candidates", p.name);
            for (ci, want) in row.iter().enumerate() {
                compare(&scan.gaps[pos][ci], want, format!("gap[{pos}][{ci}]"));
            }
        }
        assert_eq!(scan.intra.len(), p.needle.intra.len(), "{}: intra", p.name);
        for (k, layer) in p.needle.intra.iter().enumerate() {
            for (fi, row) in layer.iter().enumerate() {
                for (ci, want) in row.iter().enumerate() {
                    compare(
                        &scan.intra[k][fi][ci],
                        want,
                        format!("intra[{k}][{fi}][{ci}]"),
                    );
                }
            }
        }
    }
    println!("{} points against derivatives.json", file.points.len());
    for w in [
        &c.value,
        &c.first,
        &c.first_vs_t,
        &c.second,
        &c.second_vs_t,
        &c.needle,
        &c.needle_vs_t,
    ] {
        w.report();
    }
}

#[test]
fn grid_calls_match_tmmcore() {
    let file: File = data("derivatives.json");
    let mut c = Checks::new();
    for g in &file.grids {
        let pol = polarization(&g.polarization);
        let n_lam = g.wavelengths_nm.len();
        let n = g.layers.len();
        let grid = GridStack {
            incident: g.incident.iter().map(|&z| complex(z)).collect(),
            substrate: g.substrate.iter().map(|&z| complex(z)).collect(),
            layers: g
                .layers
                .iter()
                .map(|l| GridLayer {
                    index: l.index.iter().map(|&z| complex(z)).collect(),
                    thickness_nm: l.thickness_nm,
                })
                .collect(),
        };
        let at = |what: &str| format!("{} grid, {what}", g.polarization);

        let jac = jacobian_spectrum(&g.wavelengths_nm, &g.angles_deg, &grid, pol).unwrap();
        assert_eq!(jac.n_layers, n);
        let j = &g.jacobian;
        for i in 0..n_lam {
            for (name, got, want) in [
                ("R", jac.rta.reflectance[i], j.reflectance[i]),
                ("T", jac.rta.transmittance[i], j.transmittance[i]),
                ("A", jac.rta.absorptance[i], j.absorptance[i]),
            ] {
                c.grid
                    .check(fraction(got, want), || at(&format!("{name}[{i}]")));
            }
        }
        for at_ik in 0..n_lam * n {
            let t = j.transmittance[at_ik / n];
            c.grid.check(
                fraction(jac.d_reflectance[at_ik], j.d_reflectance[at_ik]),
                || at(&format!("dR[{at_ik}]")),
            );
            c.grid.check(
                fraction(jac.d_transmittance[at_ik], j.d_transmittance[at_ik]),
                || at(&format!("dT[{at_ik}]")),
            );
            c.grid.check(
                fraction(jac.d_absorptance[at_ik], j.d_absorptance[at_ik]),
                || at(&format!("dA[{at_ik}]")),
            );
            c.grid_vs_t.check(
                fraction_vs_t(jac.d_transmittance[at_ik], j.d_transmittance[at_ik], t),
                || at(&format!("dT[{at_ik}]")),
            );
        }

        let hess = hessian_spectrum(&g.wavelengths_nm, &g.angles_deg, &grid, pol).unwrap();
        assert_eq!(
            hess.jacobian,
            jac,
            "{}: the Hessian's first derivatives",
            at("")
        );
        let h = &g.hessian;
        for at_ijk in 0..n_lam * n * n {
            let t = j.transmittance[at_ijk / (n * n)];
            c.grid
                .check(fraction(hess.d2_reflectance[at_ijk], h.d2r[at_ijk]), || {
                    at(&format!("d2R[{at_ijk}]"))
                });
            c.grid.check(
                fraction(hess.d2_transmittance[at_ijk], h.d2t[at_ijk]),
                || at(&format!("d2T[{at_ijk}]")),
            );
            c.grid
                .check(fraction(hess.d2_absorptance[at_ijk], h.d2a[at_ijk]), || {
                    at(&format!("d2A[{at_ijk}]"))
                });
            c.grid_vs_t.check(
                fraction_vs_t(hess.d2_transmittance[at_ijk], h.d2t[at_ijk], t),
                || at(&format!("d2T[{at_ijk}]")),
            );
        }

        let candidates: Vec<Vec<Complex64>> = g
            .candidates
            .iter()
            .map(|row| row.iter().map(|&z| complex(z)).collect())
            .collect();
        let scans = needle_scan_spectrum(
            &g.wavelengths_nm,
            &g.angles_deg,
            &grid,
            pol,
            &candidates,
            &g.fractions,
        )
        .unwrap();
        let (n_cand, n_frac) = (candidates.len(), g.fractions.len());
        let nd = &g.needle;
        let gap_block = (n + 1) * n_cand * 3;
        let intra_block = n * n_frac * n_cand * 3;
        for (i, scan) in scans.iter().enumerate() {
            let t = j.transmittance[i];
            for (q, got) in [
                scan.rta.reflectance,
                scan.rta.transmittance,
                scan.rta.absorptance,
            ]
            .into_iter()
            .enumerate()
            {
                c.grid.check(fraction(got, nd.base[3 * i + q]), || {
                    at(&format!("needle base[{i}] {q}"))
                });
            }
            let mut check =
                |got: &tmmcore::RtaDerivative, start: usize, array: &[f64], what: String| {
                    for (q, v) in [got.d_reflectance, got.d_transmittance, got.d_absorptance]
                        .into_iter()
                        .enumerate()
                    {
                        c.grid.check(fraction(v, array[start + q]), || {
                            at(&format!("{what} q{q}"))
                        });
                        if q == 1 {
                            c.grid_vs_t
                                .check(fraction_vs_t(v, array[start + q], t), || {
                                    at(&format!("{what} dT"))
                                });
                        }
                    }
                };
            assert_eq!(scan.gaps.len(), n + 1, "{}", at("needle gaps"));
            for (pos, row) in scan.gaps.iter().enumerate() {
                assert_eq!(row.len(), n_cand, "{}", at("needle candidates"));
                for (ci, derivative) in row.iter().enumerate() {
                    let start = i * gap_block + (pos * n_cand + ci) * 3;
                    check(
                        derivative,
                        start,
                        &nd.gaps,
                        format!("needle gap[{i}][{pos}][{ci}]"),
                    );
                }
            }
            assert_eq!(scan.intra.len(), n, "{}", at("needle layers"));
            for (k, host) in scan.intra.iter().enumerate() {
                assert_eq!(host.len(), n_frac, "{}", at("needle fractions"));
                for (fi, row) in host.iter().enumerate() {
                    assert_eq!(row.len(), n_cand, "{}", at("needle candidates"));
                    for (ci, derivative) in row.iter().enumerate() {
                        let start = i * intra_block + ((k * n_frac + fi) * n_cand + ci) * 3;
                        check(
                            derivative,
                            start,
                            &nd.intra,
                            format!("needle intra[{i}][{k}][{fi}][{ci}]"),
                        );
                    }
                }
            }
        }
    }
    println!("{} grids against derivatives.json", file.grids.len());
    c.grid.report();
    c.grid_vs_t.report();
}
