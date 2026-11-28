//! `spectrum` against tmmcore's `rtaSpectrum` on stacks whose indices vary with
//! wavelength: the packing of the per-wavelength index lists, one angle or one
//! per wavelength, an absorbing incident medium, and a layer of no thickness.

mod common;

use common::{Worst, complex, data, relative};
use serde::Deserialize;
use tmmcore::{GridLayer, GridStack, PolarizedSpectrum, spectrum};

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    wavelengths_nm: Vec<f64>,
    angles_deg: Vec<f64>,
    incident: Vec<[f64; 2]>,
    substrate: Vec<[f64; 2]>,
    layers: Vec<RecordedLayer>,
    s: Recorded,
    p: Recorded,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: Vec<[f64; 2]>,
    thickness_nm: f64,
}

#[derive(Deserialize)]
struct Recorded {
    reflectance: Vec<f64>,
    transmittance: Vec<f64>,
    absorptance: Vec<f64>,
}

#[test]
fn spectra_match_tmmcore() {
    // Same arithmetic as the point test on a different libm; tmmcore's own
    // JavaScript-to-C check finds 4.4e-16 at worst, so these sit a few orders above.
    let mut r_err = Worst::new("R, absolute", 1e-13);
    let mut a_err = Worst::new("A, absolute", 1e-13);
    let mut t_err = Worst::new("T, relative", 1e-13);

    let file: File = data("spectra.json");
    for case in &file.cases {
        let stack = GridStack {
            incident: case.incident.iter().copied().map(complex).collect(),
            substrate: case.substrate.iter().copied().map(complex).collect(),
            layers: case
                .layers
                .iter()
                .map(|l| GridLayer {
                    index: l.index.iter().copied().map(complex).collect(),
                    thickness_nm: l.thickness_nm,
                })
                .collect(),
        };
        let got = spectrum(&case.wavelengths_nm, &case.angles_deg, &stack)
            .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        for (name, got, want) in [("s", &got.s, &case.s), ("p", &got.p, &case.p)] {
            compare(
                &case.name,
                name,
                &case.wavelengths_nm,
                got,
                want,
                [&mut r_err, &mut a_err, &mut t_err],
            );
        }
    }

    println!("{} spectra against spectra.json", file.cases.len());
    for w in [&r_err, &a_err, &t_err] {
        w.report();
    }
}

fn compare(
    case: &str,
    pol: &str,
    wavelengths_nm: &[f64],
    got: &PolarizedSpectrum,
    want: &Recorded,
    [r_err, a_err, t_err]: [&mut Worst; 3],
) {
    assert_eq!(got.reflectance.len(), wavelengths_nm.len(), "{case}");
    for (i, lambda) in wavelengths_nm.iter().enumerate() {
        let at = || format!("{case} {pol} {lambda} nm");
        r_err.check((got.reflectance[i] - want.reflectance[i]).abs(), at);
        a_err.check((got.absorptance[i] - want.absorptance[i]).abs(), at);
        t_err.check(relative(got.transmittance[i], want.transmittance[i]), at);
    }
}
