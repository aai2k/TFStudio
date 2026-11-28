//! The phase kernel against what tmmcore's JavaScript computes: the phase, GD, GDD,
//! TOD and `|c|^2` of r and t and their thickness derivatives, for the stacks of
//! tmmcore's phase tests (`tests/equivalence.mjs`, `derivatives_fd.mjs`) and a few
//! more at an absorbing incident medium and at grazing incidence.
//! `tools/reference/phase.mjs` records them, with every index as a jet, so the
//! inputs here are the numbers tmmcore was given and no jet is built in this test.

mod common;

use common::{Worst, complex, data, fraction_of_allowed};
use serde::Deserialize;
use tmmcore::{
    Jet, JetLayer, JetStack, Phase, PhaseDerivatives, Polarization, phase_dispersion,
    phase_thickness_jacobian,
};

type RecordedJet = [[f64; 2]; 4];

#[derive(Deserialize)]
struct File {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    incident: RecordedJet,
    substrate: RecordedJet,
    layers: Vec<RecordedLayer>,
    incident_sine: Option<RecordedJet>,
    r: Option<RecordedPhase>,
    t: Option<RecordedPhase>,
    jacobian_r: Option<RecordedPhase>,
    jacobian_t: Option<RecordedPhase>,
    derivatives_r: Option<RecordedDerivatives>,
    derivatives_t: Option<RecordedDerivatives>,
}

#[derive(Deserialize)]
struct RecordedLayer {
    index: RecordedJet,
    thickness_nm: Option<f64>,
}

#[derive(Deserialize)]
struct RecordedPhase {
    phase_rad: f64,
    phase_deg: f64,
    gd: f64,
    gdd: f64,
    tod: f64,
    magnitude_squared: f64,
}

#[derive(Deserialize)]
struct RecordedDerivatives {
    phase_deg: Vec<f64>,
    gd: Vec<f64>,
    gdd: Vec<f64>,
    tod: Vec<f64>,
    log_magnitude_squared: Vec<f64>,
}

fn jet(recorded: RecordedJet) -> Jet {
    Jet(recorded.map(complex))
}

fn stack(case: &Case) -> JetStack {
    JetStack {
        incident: jet(case.incident),
        substrate: jet(case.substrate),
        layers: case
            .layers
            .iter()
            .map(|l| JetLayer {
                index: jet(l.index),
                thickness_nm: l.thickness_nm.unwrap_or(f64::NAN),
            })
            .collect(),
        incident_sine: case.incident_sine.map(jet),
    }
}

/// The quantities of a coefficient, each held to `absolute + relative |reference|`.
/// The orders of the frequency derivative are in different units, so they have
/// different allowances; `worst` reports each as a fraction of its own.
struct Allowance {
    absolute: f64,
    relative: f64,
}

/// tmmcore's own equivalence test between its JavaScript and C kernels holds the
/// phase quantities to 1e-12 absolute or 1e-7 relative, loose because the C port
/// takes its sine, cosine and exponential from another libm and the third
/// frequency order is a difference of near-equal terms. This port repeats the
/// JavaScript's arithmetic operation for operation, so what differs is the libm
/// alone: the worst difference on the stacks without cancellation noise is about
/// 3e-12 relative, and each allowance is that rounded up to a power of ten and
/// multiplied by ten. The stacks with noise take the floors below.
const PHASE: Allowance = Allowance {
    absolute: 1e-12,
    relative: 1e-10,
};
const DERIVATIVE: Allowance = Allowance {
    absolute: 1e-12,
    relative: 1e-10,
};

struct Meters {
    phase: Worst,
    derivative: Worst,
}

/// `fraction_of_allowed`, except that two equal values, two zeros included (the
/// `|t|^2` of the opaque stack underflows in both programs), differ by nothing.
fn fraction(got: f64, want: f64, absolute: f64, relative: f64) -> f64 {
    if got == want {
        0.0
    } else {
        fraction_of_allowed(got, want, absolute, relative)
    }
}

/// The stack that takes the matrix product past the rescale threshold. Its
/// saturated layers make the q-th frequency order a difference of terms of size
/// `GD^q`, GD the group delay through the whole stack, about 800 fs, so two
/// roundings of the same quantity differ by `64 eps GD^q` however carefully either
/// is computed; a thickness derivative of an opaque layer adds the phase
/// thickness per nm of that layer. tmmcore's `tests/equivalence.mjs` takes these
/// floors for the same stack, and so does this test, in place of the absolute
/// allowance.
const OPAQUE: &str = "opaque layers past the rescale threshold";

/// The stacks with a layer held at the imaginary-phase bound (`K = 2.0 + 0.6i`,
/// 20 um). Their GDD and TOD carry noise from the held cosh and sinh, near 3e-10
/// fs^2 and up to 1.2e-6 fs^3 as tmmcore's `tests/derivatives_fd.mjs` measures it,
/// and the JavaScript and this port take cosh and sinh from different libms.
const CLAMPED: &str = "one clamped layer";
const CLAMPED_GDD_NOISE_FS2: f64 = 3e-10;
const CLAMPED_TOD_NOISE_FS3: f64 = 1.2e-6;

/// The noise a stack's own cancellation leaves in each frequency order, as an
/// absolute difference two roundings of the same quantity can reach, and the
/// phase per nm of its opaque layer that scales it into a thickness derivative.
struct Noise {
    group_delay_fs: Option<f64>,
    phase_per_nm: f64,
}

impl Noise {
    fn of(case: &Case) -> Option<Noise> {
        let phase_per_nm = 2.0 * std::f64::consts::PI * 2.0_f64.hypot(0.6) / case.wavelength_nm;
        if case.name == OPAQUE {
            Some(Noise {
                group_delay_fs: Some(case.t.as_ref().expect("t is defined").gd.abs()),
                phase_per_nm,
            })
        } else if case.name.starts_with(CLAMPED) {
            Some(Noise {
                group_delay_fs: None,
                phase_per_nm,
            })
        } else {
            None
        }
    }

    fn quantity(&self, order: i32) -> f64 {
        match (self.group_delay_fs, order) {
            (Some(gd), order) => 64.0 * f64::EPSILON * gd.powi(order),
            (None, 2) => CLAMPED_GDD_NOISE_FS2,
            (None, 3) => CLAMPED_TOD_NOISE_FS3,
            (None, _) => 0.0,
        }
    }

    fn derivative(&self, order: i32) -> f64 {
        self.quantity(order) * self.phase_per_nm
    }
}

fn compare_phase(
    got: &Phase,
    want: &RecordedPhase,
    noise: Option<&Noise>,
    at: &str,
    m: &mut Worst,
) {
    let pairs = [
        ("phase", got.phase_rad, want.phase_rad, 0),
        ("phase in degrees", got.phase_deg, want.phase_deg, 0),
        ("GD", got.gd, want.gd, 1),
        ("GDD", got.gdd, want.gdd, 2),
        ("TOD", got.tod, want.tod, 3),
        ("|c|^2", got.magnitude_squared, want.magnitude_squared, 0),
    ];
    for (what, g, w, order) in pairs {
        // |c|^2 can sit far below 1: compare it relative to itself alone.
        let mut absolute = if what == "|c|^2" { 0.0 } else { PHASE.absolute };
        if let (Some(noise), true) = (noise, what != "|c|^2") {
            absolute = absolute.max(noise.quantity(order));
        }
        m.check(fraction(g, w, absolute, PHASE.relative), || {
            format!("{at} {what}")
        });
    }
}

fn compare_derivatives(
    got: &PhaseDerivatives,
    want: &RecordedDerivatives,
    noise: Option<&Noise>,
    at: &str,
    m: &mut Worst,
) {
    let columns = [
        ("d phase", &got.phase_deg, &want.phase_deg, 0),
        ("d GD", &got.gd, &want.gd, 1),
        ("d GDD", &got.gdd, &want.gdd, 2),
        ("d TOD", &got.tod, &want.tod, 3),
        (
            "d ln|c|^2",
            &got.log_magnitude_squared,
            &want.log_magnitude_squared,
            0,
        ),
    ];
    for (what, g, w, order) in columns {
        assert_eq!(g.len(), w.len(), "{at} {what}: one entry per layer");
        let absolute = noise.map_or(DERIVATIVE.absolute, |n| {
            DERIVATIVE.absolute.max(n.derivative(order))
        });
        for (i, (g, w)) in g.iter().zip(w).enumerate() {
            m.check(fraction(*g, *w, absolute, DERIVATIVE.relative), || {
                format!("{at} {what}[{i}]")
            });
        }
    }
}

#[test]
fn matches_tmmcore() {
    let file: File = data("phase.json");
    let mut m = Meters {
        phase: Worst::new("phase quantities, fraction of allowance", 1.0),
        derivative: Worst::new("thickness derivatives, fraction of allowance", 1.0),
    };
    let mut zero_coefficients = 0;
    for case in &file.cases {
        let pol = match case.polarization.as_str() {
            "s" => Polarization::S,
            _ => Polarization::P,
        };
        let stack = stack(case);
        let plain =
            phase_dispersion(case.wavelength_nm, case.angle_deg, pol, None, &stack).expect("valid");
        let jacobian =
            phase_thickness_jacobian(case.wavelength_nm, case.angle_deg, pol, None, &stack)
                .expect("valid");
        let at = |side: &str| format!("{} ({side})", case.name);
        let noise = Noise::of(case);

        for (got, want, side) in [(&plain.r, &case.r, "r"), (&plain.t, &case.t, "t")] {
            assert_eq!(got.is_some(), want.is_some(), "{}: phase defined", at(side));
            if let (Some(g), Some(w)) = (got, want) {
                compare_phase(g, w, noise.as_ref(), &at(side), &mut m.phase);
            } else {
                zero_coefficients += 1;
            }
        }
        let sides = [
            (
                &jacobian.r,
                &case.jacobian_r,
                &case.derivatives_r,
                "r jacobian",
            ),
            (
                &jacobian.t,
                &case.jacobian_t,
                &case.derivatives_t,
                "t jacobian",
            ),
        ];
        for (got, want, want_derivatives, side) in sides {
            assert_eq!(got.is_some(), want.is_some(), "{}: phase defined", at(side));
            if let (Some(g), Some(w), Some(d)) = (got, want, want_derivatives) {
                compare_phase(&g.phase, w, noise.as_ref(), &at(side), &mut m.phase);
                compare_derivatives(
                    &g.derivatives,
                    d,
                    noise.as_ref(),
                    &at(side),
                    &mut m.derivative,
                );
            }
        }
    }
    println!(
        "{} cases, {zero_coefficients} coefficients exactly zero",
        file.cases.len()
    );
    m.phase.report();
    m.derivative.report();
}
