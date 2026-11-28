//! The cone-angle average against the JavaScript app's: the rays and weights of a cone, the
//! node count the rule settles on, and the Optical Evaluation spectra of designs lit by a cone.
//! The numbers are recorded by `tools/reference/cone.mjs`.

mod common;

use common::{Worst, data};
use serde::Deserialize;
use serde_json::Value;
use std::convert::Infallible;
use std::f64::consts::PI;
use tf_design::Design;
use tf_optics::EvalMode;
use tf_optics::cone::{ConeNode, ConeSpec, cone_nodes, resolve_cone, spectrum_in_cone};

#[derive(Deserialize)]
struct File {
    nodes: Vec<NodeCase>,
    resolved: Vec<ResolvedCase>,
    spectra: Vec<SpectrumCase>,
}

#[derive(Deserialize)]
struct Node {
    aoi_deg: f64,
    weight: f64,
}

#[derive(Deserialize)]
struct NodeCase {
    cone: String,
    spec: Value,
    axis_deg: f64,
    /// `null` for the spec's own grid points.
    count: Option<usize>,
    nodes: Vec<Node>,
}

#[derive(Deserialize)]
struct ResolvedCase {
    cone: String,
    spec: Value,
    axis_deg: f64,
    quantity: String,
    count: usize,
    average: f64,
    nodes: Vec<Node>,
}

#[derive(Deserialize)]
struct SpectrumCase {
    name: String,
    design: Value,
    eval_mode: String,
    params: Params,
    wavelengths_nm: Vec<f64>,
    series: Vec<Series>,
}

#[derive(Deserialize)]
struct Params {
    thetas: Vec<f64>,
}

#[derive(Deserialize)]
struct Series {
    theta: f64,
    #[serde(flatten)]
    curves: std::collections::BTreeMap<String, Vec<f64>>,
}

/// The quantities of the angle of incidence (degrees) the rule is recorded on, in closed form.
fn quantity(name: &str, a: f64) -> f64 {
    let deg = PI / 180.0;
    match name {
        "cosine" => (a * deg).cos(),
        "smooth" => 0.9 + 0.001 * a * a,
        "peak12" => 1.0 / (1.0 + ((a - 12.0) / 0.4).powi(2)),
        "peak5" => 1.0 / (1.0 + ((a - 5.0) / 0.15).powi(2)),
        "ripple" => 0.5 + 0.5 * (a * 9.0).cos(),
        other => panic!("no quantity {other}"),
    }
}

fn spec_of(raw: &Value) -> ConeSpec {
    ConeSpec::from_json(Some(raw))
}

fn check_nodes(got: &[ConeNode], want: &[Node], what: &str, angle: &mut Worst, weight: &mut Worst) {
    assert_eq!(got.len(), want.len(), "{what}: how many rays");
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        angle.check((g.aoi_deg - w.aoi_deg).abs(), || format!("{what}, ray {i}"));
        weight.check((g.weight - w.weight).abs(), || format!("{what}, ray {i}"));
    }
}

#[test]
fn the_rays_and_weights_are_the_javascript_ones() {
    // The nodes come from sines, cosines and arc functions on each side, which another libm
    // can move by a few ulp. A ray at the edge of the cone, or where the arc becomes a full
    // ring, has a weight of 2 acos(c) with c within an ulp of 1 or -1, and acos turns that ulp
    // into an error of the order of its square root; the spectra, which add the rays up,
    // agree to 1e-15 all the same.
    let mut angle = Worst::new("ray angle, degrees", 1e-11);
    let mut weight = Worst::new("ray weight", 1e-9);
    let file: File = data("cone.json");
    assert!(file.nodes.len() >= 300);
    for case in &file.nodes {
        let got = cone_nodes(&spec_of(&case.spec), case.axis_deg, case.count);
        let what = format!(
            "{} at {} deg, count {:?}",
            case.cone, case.axis_deg, case.count
        );
        check_nodes(&got, &case.nodes, &what, &mut angle, &mut weight);
    }
    angle.report();
    weight.report();
}

#[test]
fn the_node_count_rule_settles_where_the_javascript_does() {
    let mut angle = Worst::new("kept ray angle, degrees", 1e-11);
    let mut weight = Worst::new("kept ray weight", 1e-13);
    let mut average = Worst::new("average", 1e-13);
    let file: File = data("cone.json");
    for case in &file.resolved {
        let spec = spec_of(&case.spec);
        let what = format!("{} at {} deg, {}", case.cone, case.axis_deg, case.quantity);
        let resolved = resolve_cone(
            &spec,
            case.axis_deg,
            |nodes| -> Result<f64, Infallible> {
                Ok(nodes
                    .iter()
                    .map(|n| n.weight * quantity(&case.quantity, n.aoi_deg))
                    .sum())
            },
            |a, b| (a - b).abs(),
        )
        .unwrap();
        assert_eq!(resolved.count, case.count, "{what}: the count");
        check_nodes(&resolved.nodes, &case.nodes, &what, &mut angle, &mut weight);
        average.check((resolved.average - case.average).abs(), || what.clone());
    }
    println!(
        "counts: {:?}",
        file.resolved.iter().map(|c| c.count).collect::<Vec<_>>()
    );
    angle.report();
    weight.report();
    average.report();
}

#[test]
fn designs_lit_by_a_cone_have_the_javascript_optical_evaluation_spectra() {
    // The kernel holds to 1e-13 at one angle; the average adds up to 480 of them, weighted by
    // weights that agree to 1e-13, and a ray's angle that differs in the last digits moves its
    // value by that times the slope.
    let mut r = Worst::new("R, absolute", 1e-11);
    let mut a = Worst::new("A, absolute", 1e-11);
    let mut t = Worst::new("T, absolute", 1e-11);
    let file: File = data("cone.json");
    let mut spectra = 0;
    for case in &file.spectra {
        let design = Design::from_json(&case.design.to_string()).unwrap();
        let mode = EvalMode::from_name(&case.eval_mode).unwrap();
        assert_eq!(case.series.len(), case.params.thetas.len());
        for series in &case.series {
            let got = spectrum_in_cone(&design, &case.wavelengths_nm, series.theta, mode)
                .unwrap_or_else(|e| panic!("{}: {e}", case.name));
            for (curve, ours) in [
                ("R", &got.average.reflectance),
                ("T", &got.average.transmittance),
                ("A", &got.average.absorptance),
                ("Rs", &got.s.reflectance),
                ("Ts", &got.s.transmittance),
                ("As", &got.s.absorptance),
                ("Rp", &got.p.reflectance),
                ("Tp", &got.p.transmittance),
                ("Ap", &got.p.absorptance),
            ] {
                let reference = &series.curves[curve];
                assert_eq!(ours.len(), reference.len(), "{}", case.name);
                for (i, (&x, &y)) in ours.iter().zip(reference).enumerate() {
                    let at = || {
                        format!(
                            "{} {} deg {curve} {} nm",
                            case.name, series.theta, case.wavelengths_nm[i]
                        )
                    };
                    let difference = (x - y).abs();
                    match curve.as_bytes()[0] {
                        b'R' => r.check(difference, at),
                        b'A' => a.check(difference, at),
                        _ => t.check(difference, at),
                    }
                }
            }
            spectra += 1;
        }
    }
    println!("{spectra} spectra, 9 curves each");
    for w in [&r, &a, &t] {
        w.report();
    }
}

#[test]
fn a_cone_that_does_not_spread_the_beam_is_the_single_angle_spectrum_to_the_last_bit() {
    let file: File = data("cone.json");
    let case = file
        .spectra
        .iter()
        .find(|c| c.name == "cone off")
        .expect("the cone-off case");
    let design = Design::from_json(&case.design.to_string()).unwrap();
    let mode = EvalMode::from_name(&case.eval_mode).unwrap();
    for series in &case.series {
        let cone = spectrum_in_cone(&design, &case.wavelengths_nm, series.theta, mode).unwrap();
        let plain = tf_optics::spectrum(&design, &case.wavelengths_nm, series.theta, mode).unwrap();
        assert_eq!(cone.s, plain.s);
        assert_eq!(cone.p, plain.p);
        assert_eq!(cone.average, plain.average());
        assert_eq!(cone.rays, 1);
    }
}
