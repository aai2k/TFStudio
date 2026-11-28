//! The least-squares view of the merit function against the JavaScript app's engine, on every
//! design of its test corpus (recorded by `tools/reference/jacobian.mjs`): the residuals, the
//! analytic Jacobian over the free layers, the gradient of the merit and the merit, at the
//! engine's own start. A few designs are run in each surface mode and way of scoring.
//!
//! A second test holds the Jacobian to central differences of this crate's own residuals,
//! which share no code with it.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use serde_json::Value;
use tf_design::{Design, Layer};
use tf_merit::{
    Context, Differences, Kind, Operand, evaluate_in, fd_jacobian, free_variables, jacobian,
    merit_at, merit_gradient, residual_counts, residuals,
};

#[derive(Deserialize)]
struct File {
    lists: std::collections::BTreeMap<String, Vec<Value>>,
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackLayer {
    material: String,
    thickness: f64,
    locked: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    list: String,
    surface_mode: String,
    mf_eval_mode: String,
    back_layers: Vec<BackLayer>,
    rows: Option<Vec<Value>>,
    error: Option<String>,
    #[serde(default)]
    thicknesses: Vec<f64>,
    #[serde(default)]
    free: Vec<usize>,
    #[serde(default)]
    residuals: Vec<Option<f64>>,
    jacobian: Option<Vec<Vec<Option<f64>>>>,
    #[serde(default)]
    gradient: Vec<Option<f64>>,
    mf: Option<f64>,
}

fn rows_of(file: &File, run: &Run) -> Vec<Operand> {
    match run.list.as_str() {
        "own" => run.rows.as_ref().unwrap().iter(),
        other => file.lists[other].iter(),
    }
    .map(Operand::from_value)
    .collect()
}

fn design_of(name: &str, run: &Run) -> Design {
    let mut design = Design::read(&design_file(&format!("{name}.tfs"))).unwrap();
    design.surface_mode = Some(run.surface_mode.clone());
    design.mf_eval_mode = Some(run.mf_eval_mode.clone());
    design.back_layers = run
        .back_layers
        .iter()
        .map(|l| {
            let mut layer = Layer::new(&l.material, l.thickness);
            layer.locked = l.locked.then_some(true);
            layer
        })
        .collect();
    design
}

/// The id and type of the row each residual belongs to, for a message.
fn labels(rows: &[Operand], evaluation: &tf_merit::Evaluation) -> Vec<String> {
    let mut out = Vec::new();
    for (op, count) in rows.iter().zip(residual_counts(rows, evaluation)) {
        out.extend((0..count).map(|_| format!("{} {}", op.id, op.type_code)));
    }
    out
}

fn reads_unevaluated(rows: &[Operand]) -> bool {
    rows.iter().any(|r| matches!(r.kind, Kind::NotEvaluatedYet))
}

/// The largest entry of a row, which a difference in it is measured against, but not under
/// `floor` per nm: a row of every slope below that, such as the absorptance of lossless layers,
/// is rounding noise of about 1e-17, and is compared absolutely.
fn size(row: &[f64], floor: f64) -> f64 {
    row.iter().fold(floor, |m, v| m.max(v.abs()))
}

#[test]
fn the_residuals_jacobian_and_gradient_are_the_javascript_engines() {
    let file: File = data("jacobian.json");
    let mut residual = Worst::new("residual", 1e-9);
    // A wavelength is found to about 1e-6 nm, and to 1e-4 nm where the peak is flat (see
    // merit.rs). A wavelength row's residual is that over 500 nm; a row that sums a wavelength
    // and a fraction keeps the nm.
    let mut extremum_residual = Worst::new("extremum residual", 1e-4);
    let mut plain_row = Worst::new("Jacobian row, of its largest", 1e-8);
    let mut extremum_row = Worst::new("extremum Jacobian row, of its largest", 1e-4);
    let mut gradient = Worst::new("gradient, of its largest", 1e-6);
    let mut merit = Worst::new("merit", 1e-9);
    let (mut runs, mut declined, mut rows_compared) = (0, 0, 0);
    for recorded in &file.designs {
        for run in &recorded.runs {
            let at = format!(
                "{} {} {}+{}",
                recorded.name, run.list, run.surface_mode, run.mf_eval_mode
            );
            if run.error.is_some() {
                continue;
            }
            let rows = rows_of(&file, run);
            if reads_unevaluated(&rows) {
                continue;
            }
            let design = design_of(&recorded.name, run);
            let context = Context::new(&design)
                .unwrap()
                .with_thicknesses(&run.thicknesses);
            let free = free_variables(&context);
            assert_eq!(free, run.free, "{at}: free variables");
            let evaluation = evaluate_in(&context, &rows);
            runs += 1;

            let got = residuals(&rows, &evaluation).unwrap();
            assert_eq!(got.len(), run.residuals.len(), "{at}: residual count");
            for (i, (g, want)) in got.iter().zip(&run.residuals).enumerate() {
                let checker = if list_has_extremum(&run.list) {
                    &mut extremum_residual
                } else {
                    &mut residual
                };
                checker.check((g - want.unwrap()).abs(), || {
                    format!("{at}: residual {i} ({})", labels(&rows, &evaluation)[i])
                });
            }
            if !list_has_extremum(&run.list) {
                merit.check(
                    (merit_at(&context, &rows, &run.thicknesses) - run.mf.unwrap()).abs()
                        / run.mf.unwrap().max(1e-12),
                    || format!("{at}: merit"),
                );
            }

            let analytic = jacobian(&context, &rows, &evaluation, &free).unwrap();
            match (&analytic, &run.jacobian) {
                (None, None) => declined += 1,
                (Some(_), None) | (None, Some(_)) => {
                    panic!("{at}: one declines the Jacobian and the other does not")
                }
                (Some(got), Some(want)) => {
                    assert_eq!(got.len(), want.len(), "{at}: Jacobian rows");
                    let uses_extremum = list_has_extremum(&run.list);
                    for (r, (g, w)) in got.iter().zip(want).enumerate() {
                        let w: Vec<f64> = w.iter().map(|v| v.unwrap()).collect();
                        let scale = size(&w, 1e-6);
                        let checker = if uses_extremum {
                            &mut extremum_row
                        } else {
                            &mut plain_row
                        };
                        for (c, (a, b)) in g.iter().zip(&w).enumerate() {
                            checker.check((a - b).abs() / scale, || {
                                format!("{at}: row {r} column {c}")
                            });
                        }
                        rows_compared += 1;
                    }
                }
            }
            // The gradient of a merit whose Jacobian is declined is the central difference of
            // the merit itself, with the same step and bounds on both sides.
            let want_gradient: Vec<f64> = run.gradient.iter().map(|v| v.unwrap()).collect();
            let got_gradient =
                merit_gradient(&context, &rows, &free, &Differences::default()).unwrap();
            let scale = size(&want_gradient, 1e-6);
            for (k, (a, b)) in got_gradient.iter().zip(&want_gradient).enumerate() {
                gradient.check((a - b).abs() / scale, || format!("{at}: gradient {k}"));
            }
        }
    }
    residual.report();
    extremum_residual.report();
    plain_row.report();
    extremum_row.report();
    gradient.report();
    merit.report();
    println!("  {runs} runs, {rows_compared} Jacobian rows, {declined} declined");
    assert!(runs > 100 && rows_compared > 10_000 && declined >= 25);
}

/// The lists that hold worst-case rows or wavelength rows, whose slope is read at a
/// wavelength found to about 1e-6 nm.
fn list_has_extremum(list: &str) -> bool {
    list == "extremum"
}

/// The central differences of the residuals over the free variables, each moved by `step_nm`
/// up and down.
fn central_differences(
    context: &Context,
    rows: &[Operand],
    free: &[usize],
    step_nm: f64,
) -> Vec<Vec<f64>> {
    let thicknesses = context.thicknesses_nm();
    let at = |k: usize, move_nm: f64| {
        let mut moved = thicknesses.clone();
        moved[k] += move_nm;
        let there = context.with_thicknesses(&moved);
        residuals(rows, &evaluate_in(&there, rows)).unwrap()
    };
    let mut out: Vec<Vec<f64>> = Vec::new();
    for (c, &k) in free.iter().enumerate() {
        let (up, down) = (at(k, step_nm), at(k, -step_nm));
        out.resize(up.len(), vec![0.0; free.len()]);
        for (r, row) in out.iter_mut().enumerate() {
            row[c] = (up[r] - down[r]) / (2.0 * step_nm);
        }
    }
    out
}

#[test]
fn the_jacobian_is_the_central_differences_of_the_residuals() {
    let file: File = data("jacobian.json");
    // The rows of the `extremum` list are left to the comparison above: the wavelength of an
    // extremum is found to 1e-6 nm, which a difference over 0.002 nm of thickness would read as
    // a slope error of 5e-4 nm per nm.
    let mut miss = Worst::new("Jacobian row against differences", 2e-6);
    let mut engine_differences = Worst::new("Jacobian row against fd_jacobian", 1e-3);
    let (mut runs, mut rows_compared) = (0, 0);
    for recorded in &file.designs {
        for run in recorded.runs.iter().filter(|r| r.list == "plain") {
            let at = format!(
                "{} {}+{}",
                recorded.name, run.surface_mode, run.mf_eval_mode
            );
            // A thickness bound reads the thinnest or the thickest layer of its range, and
            // where layers tie (the layers of a quarter-wave mirror) the slope is the first
            // one's, a subgradient: a central difference reads half of it. Those rows, and the
            // row that reads one, are held to the JavaScript's above.
            let rows: Vec<Operand> = rows_of(&file, run)
                .into_iter()
                .filter(|r| !["mnt", "mxt", "mntmath"].contains(&r.id.as_str()))
                .collect();
            let design = design_of(&recorded.name, run);
            let context = Context::new(&design)
                .unwrap()
                .with_thicknesses(&run.thicknesses);
            let free = free_variables(&context);
            let evaluation = evaluate_in(&context, &rows);
            let analytic = jacobian(&context, &rows, &evaluation, &free)
                .unwrap()
                .expect("the plain rows have a Jacobian");
            let numeric = central_differences(&context, &rows, &free, 1e-3);
            assert_eq!(numeric.len(), analytic.len(), "{at}: rows");
            // What the engine takes where the analytic rows decline: a step of 0.01 nm or
            // 1e-4 of the layer, which for a layer of 3000 nm is 0.3 nm and reads a slope off
            // by 5e-5; no bound is in reach of the corpus designs at this step.
            let fallback = fd_jacobian(
                &context,
                &rows,
                &free,
                analytic.len(),
                &Differences {
                    step_nm: 0.01,
                    min_nm: 0.0,
                    max_nm: f64::INFINITY,
                },
            )
            .unwrap();
            runs += 1;
            let names = labels(&rows, &evaluation);
            for (r, (a, n)) in analytic.iter().zip(&numeric).enumerate() {
                // A row is compared with its own largest entry, and not under 1e-4 per nm: a
                // row that is a difference or a sum of two band averages has slopes that
                // cancel to 1e-9 of theirs, while each average's central difference is off by
                // its step squared times the third derivative over 6, about 3e-7 of its
                // slope for layers a quarter wave thick at a step of 0.01 nm and 3e-9 at the
                // 0.001 nm used here.
                let scale = size(n, 1e-4);
                for (c, (x, y)) in a.iter().zip(&fallback[r]).enumerate() {
                    engine_differences.check((x - y).abs() / scale, || {
                        format!("{at}: row {r} ({}) column {c}", names[r])
                    });
                }
                for (c, (x, y)) in a.iter().zip(n).enumerate() {
                    miss.check((x - y).abs() / scale, || {
                        format!(
                            "{at}: row {r} ({}) column {c}: {x:e} against {y:e}",
                            names[r]
                        )
                    });
                }
                rows_compared += 1;
            }
        }
    }
    miss.report();
    engine_differences.report();
    println!("  {runs} runs, {rows_compared} rows");
    assert!(runs > 25);
}
