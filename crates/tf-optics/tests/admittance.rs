//! The admittance loci against what the Admittance Diagram window of the JavaScript
//! TFStudio computes (`sampleArcAdaptive` and `buildDiagramData`, recorded by
//! `tools/reference/admittance.mjs`): arcs chosen to be hard to sample, and every design
//! file of the corpus on the sides it has layers on, in both planes, at normal and
//! oblique incidence.

mod common;

use common::{Worst, data, design_file};
use num_complex::Complex64;
use serde::Deserialize;
use tf_design::Design;
use tf_optics::{AdmittanceSide, LocusPlane, LocusPolarization, admittance_loci, sample_arc};
use tmmcore::Polarization;

#[derive(Deserialize)]
struct File {
    arcs: Vec<RecordedArc>,
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
struct RecordedArc {
    name: String,
    y_r: [f64; 2],
    eta: [f64; 2],
    delta: [f64; 2],
    re: Vec<Option<f64>>,
    im: Vec<Option<f64>>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    cases: Vec<RecordedCase>,
}

#[derive(Deserialize)]
struct RecordedCase {
    side: String,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: String,
    view: String,
    series: Option<Vec<RecordedSeries>>,
}

#[derive(Deserialize)]
struct RecordedSeries {
    pol: String,
    layers: usize,
    y: Vec<[Option<f64>; 2]>,
    eta0: [Option<f64>; 2],
    eta_s: [Option<f64>; 2],
    marks: RecordedMarks,
    arcs: Vec<RecordedDesignArc>,
}

#[derive(Deserialize)]
struct RecordedMarks {
    y0: [Option<f64>; 2],
    eta0: [Option<f64>; 2],
    eta_s: [Option<f64>; 2],
}

#[derive(Deserialize)]
struct RecordedDesignArc {
    k: usize,
    layer_number: usize,
    material: Option<String>,
    re: Vec<Option<f64>>,
    im: Vec<Option<f64>>,
}

fn pair(p: [f64; 2]) -> Complex64 {
    Complex64::new(p[0], p[1])
}

fn value(p: [Option<f64>; 2]) -> Complex64 {
    Complex64::new(p[0].unwrap_or(f64::NAN), p[1].unwrap_or(f64::NAN))
}

/// The difference of two numbers as a fraction of what is allowed: `FLOOR` of the scale
/// of the whole curve plus `RELATIVE` of the reference, since a point near an axis is a
/// small difference of large terms. The arithmetic is the JavaScript's, so what differs is
/// the platform's libm; the worst difference seen is about 2e-12 relative.
const RELATIVE: f64 = 1e-10;
const FLOOR: f64 = 1e-13;

fn fraction(got: f64, want: f64, scale: f64) -> f64 {
    if got == want || (got.is_nan() && want.is_nan()) {
        0.0
    } else {
        (got - want).abs() / (FLOOR * scale + RELATIVE * want.abs())
    }
}

/// The largest absolute value of a recorded curve, at least 1.
fn scale_of(re: &[Option<f64>], im: &[Option<f64>]) -> f64 {
    re.iter()
        .chain(im)
        .filter_map(|v| *v)
        .fold(1.0_f64, |m, v| m.max(v.abs()))
}

fn compare_curve(
    got_re: &[f64],
    got_im: &[f64],
    want_re: &[Option<f64>],
    want_im: &[Option<f64>],
    at: &str,
    worst: &mut Worst,
) {
    assert_eq!(got_re.len(), want_re.len(), "{at}: points");
    let scale = scale_of(want_re, want_im);
    for (i, (g, w)) in got_re.iter().zip(want_re).enumerate() {
        worst.check(fraction(*g, w.unwrap_or(f64::NAN), scale), || {
            format!("{at} re[{i}]")
        });
    }
    for (i, (g, w)) in got_im.iter().zip(want_im).enumerate() {
        worst.check(fraction(*g, w.unwrap_or(f64::NAN), scale), || {
            format!("{at} im[{i}]")
        });
    }
}

fn compare_point(got: Complex64, want: Complex64, scale: f64, at: &str, worst: &mut Worst) {
    worst.check(fraction(got.re, want.re, scale), || format!("{at} re"));
    worst.check(fraction(got.im, want.im, scale), || format!("{at} im"));
}

#[test]
fn arcs_match_the_javascript_sampler() {
    let file: File = data("admittance.json");
    let mut worst = Worst::new("arc point, fraction of allowance", 1.0);
    for arc in &file.arcs {
        let points = sample_arc(
            pair(arc.y_r),
            pair(arc.eta),
            pair(arc.delta),
            LocusPlane::Admittance,
            Complex64::new(1.0, 0.0),
        );
        let re: Vec<f64> = points.iter().map(|p| p.re).collect();
        let im: Vec<f64> = points.iter().map(|p| p.im).collect();
        compare_curve(&re, &im, &arc.re, &arc.im, &arc.name, &mut worst);
    }
    worst.report();
}

#[test]
fn designs_match_the_admittance_diagram_window() {
    let file: File = data("admittance.json");
    let mut worst = Worst::new("locus, fraction of allowance", 1.0);
    let (mut designs, mut series_count) = (0, 0);
    for recorded in &file.designs {
        designs += 1;
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        for case in &recorded.cases {
            let at = format!(
                "{} {} {} deg {} {}",
                recorded.name, case.side, case.angle_deg, case.polarization, case.view
            );
            let side = if case.side == "front" {
                AdmittanceSide::Front
            } else {
                AdmittanceSide::Back
            };
            let polarization = match case.polarization.as_str() {
                "s" => LocusPolarization::S,
                "p" => LocusPolarization::P,
                _ => LocusPolarization::Both,
            };
            let plane = if case.view == "reflection" {
                LocusPlane::Reflection
            } else {
                LocusPlane::Admittance
            };
            let got = admittance_loci(
                &design,
                side,
                case.wavelength_nm,
                case.angle_deg,
                polarization,
                plane,
            )
            .unwrap_or_else(|e| panic!("{at}: {e}"));
            let (Some(got), Some(want)) = (got, &case.series) else {
                assert!(
                    case.series.is_none(),
                    "{at}: the JavaScript has loci, we have none"
                );
                continue;
            };
            assert_eq!(got.len(), want.len(), "{at}: polarizations");
            for (locus, w) in got.iter().zip(want) {
                series_count += 1;
                let at = format!("{at} {}", w.pol);
                let pol = if w.pol == "s" {
                    Polarization::S
                } else {
                    Polarization::P
                };
                assert_eq!(locus.polarization, pol, "{at}");
                assert_eq!(locus.layer_count, w.layers, "{at}");
                assert_eq!(locus.interfaces.len(), w.y.len(), "{at}");
                let scale =
                    w.y.iter()
                        .flatten()
                        .filter_map(|v| *v)
                        .fold(1.0_f64, |m, v| m.max(v.abs()));
                for (i, (g, v)) in locus.interfaces.iter().zip(&w.y).enumerate() {
                    compare_point(*g, value(*v), scale, &format!("{at} Y[{i}]"), &mut worst);
                }
                compare_point(
                    locus.incident,
                    value(w.eta0),
                    scale,
                    &format!("{at} eta0"),
                    &mut worst,
                );
                compare_point(
                    locus.substrate,
                    value(w.eta_s),
                    scale,
                    &format!("{at} eta_s"),
                    &mut worst,
                );
                compare_point(
                    locus.marks.front,
                    value(w.marks.y0),
                    1.0,
                    &format!("{at} mark Y0"),
                    &mut worst,
                );
                compare_point(
                    locus.marks.incident,
                    value(w.marks.eta0),
                    1.0,
                    &format!("{at} mark eta0"),
                    &mut worst,
                );
                compare_point(
                    locus.marks.substrate,
                    value(w.marks.eta_s),
                    1.0,
                    &format!("{at} mark eta_s"),
                    &mut worst,
                );
                assert_eq!(locus.arcs.len(), w.arcs.len(), "{at}: arcs");
                for (arc, wa) in locus.arcs.iter().zip(&w.arcs) {
                    let at = format!("{at} arc {}", wa.k);
                    assert_eq!(arc.position, wa.k, "{at}");
                    assert_eq!(arc.layer_number, wa.layer_number, "{at}");
                    assert_eq!(
                        Some(arc.material_id.as_str()),
                        wa.material.as_deref(),
                        "{at}"
                    );
                    compare_curve(&arc.re, &arc.im, &wa.re, &wa.im, &at, &mut worst);
                }
            }
        }
    }
    worst.report();
    println!("  {designs} designs, {series_count} loci");
    assert!(designs >= 20);
}
