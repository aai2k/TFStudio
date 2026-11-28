//! The Newton system against the JavaScript app's engine, on every design of its test corpus
//! (recorded by `tools/reference/newton.mjs`): the gradient `J^T r`, the Hessian and which of
//! the exact Hessian and Gauss-Newton the engine took, at its own start. A few designs are run
//! in each surface mode and way of scoring.
//!
//! A second test holds the exact Hessian to central differences of the analytic gradient, which
//! shares no code with the curvature.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use serde_json::Value;
use tf_design::{Design, Layer};
use tf_merit::{Context, Differences, HessianModel, Kind, Operand, free_variables, newton_system};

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
    start: Vec<f64>,
    #[serde(default)]
    free: Vec<usize>,
    model: Option<String>,
    #[serde(default)]
    hessian: Vec<Vec<Option<f64>>>,
    #[serde(default)]
    gradient: Vec<Option<f64>>,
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

fn reads_unevaluated(rows: &[Operand]) -> bool {
    rows.iter().any(|r| matches!(r.kind, Kind::NotEvaluatedYet))
}

/// Whether a list holds a row read at a wavelength found to about 1e-6 nm, which moves a
/// Jacobian row by up to 1e-4 of its size.
fn has_extremum(rows: &[Operand]) -> bool {
    rows.iter().any(|r| {
        r.kind.is_extremum_row()
            || matches!(
                r.kind,
                Kind::Phase(_) | Kind::Ellipsometric(_) | Kind::FieldPeak
            )
    })
}

#[test]
fn the_newton_system_is_the_javascript_engines() {
    let file: File = data("newton.json");
    let mut curved = Worst::new("Hessian with curvature, of its largest", 1e-8);
    let mut gauss = Worst::new("Gauss-Newton Hessian, of its largest", 1e-8);
    let mut extremum = Worst::new("Hessian of an extremum list", 1e-4);
    let mut gradient = Worst::new("gradient, of its largest", 1e-8);
    let (mut runs, mut with_curvature) = (0, 0);
    for recorded in &file.designs {
        for run in &recorded.runs {
            let at = format!(
                "{} {} {}+{}",
                recorded.name, run.list, run.surface_mode, run.mf_eval_mode
            );
            let rows = rows_of(&file, run);
            if run.error.is_some() || reads_unevaluated(&rows) {
                continue;
            }
            let design = design_of(&recorded.name, run);
            let context = Context::new(&design).unwrap().with_thicknesses(&run.start);
            let free = free_variables(&context);
            assert_eq!(free, run.free, "{at}: free variables");
            let system = newton_system(&context, &rows, &free, &Differences::default()).unwrap();
            let want_model = match run.model.as_deref().unwrap() {
                "newton" => HessianModel::Newton,
                _ => HessianModel::GaussNewton,
            };
            assert_eq!(system.model, want_model, "{at}: which Hessian");
            runs += 1;
            with_curvature += usize::from(system.model == HessianModel::Newton);

            let largest = |values: &mut dyn Iterator<Item = f64>| {
                values.fold(1e-12_f64, |m, v| m.max(v.abs()))
            };
            let hessian_scale = largest(&mut run.hessian.iter().flatten().map(|v| v.unwrap()));
            let gradient_scale = largest(&mut run.gradient.iter().map(|v| v.unwrap()));
            let checker = if has_extremum(&rows) {
                &mut extremum
            } else if system.model == HessianModel::Newton {
                &mut curved
            } else {
                &mut gauss
            };
            for (a, row) in system.hessian.iter().enumerate() {
                for (b, got) in row.iter().enumerate() {
                    let want = run.hessian[a][b].unwrap();
                    checker.check((got - want).abs() / hessian_scale, || {
                        format!("{at}: Hessian {a},{b}")
                    });
                }
            }
            let grad_checker = if has_extremum(&rows) {
                &mut extremum
            } else {
                &mut gradient
            };
            for (a, got) in system.gradient.iter().enumerate() {
                let want = run.gradient[a].unwrap();
                grad_checker.check((got - want).abs() / gradient_scale, || {
                    format!("{at}: gradient {a}")
                });
            }
        }
    }
    for worst in [&curved, &gauss, &extremum, &gradient] {
        worst.report();
    }
    println!("  {runs} runs, {with_curvature} with curvature");
    assert!(runs >= 100 && with_curvature >= 40);
}

/// The exact Hessian of half the sum of squares is the derivative of its gradient: central
/// differences of `J^T r`, taken one variable at a time, give its columns.
#[test]
fn the_curvature_is_the_derivative_of_the_gradient() {
    let file: File = data("newton.json");
    let mut worst = Worst::new("Hessian against differences, of its largest", 1e-6);
    let mut checked = 0;
    for recorded in &file.designs {
        for run in &recorded.runs {
            // A worst case is given no curvature (see the module header), so the identity does
            // not hold for it.
            if run.error.is_some()
                || run.model.as_deref() != Some("newton")
                || ["own", "worst"].contains(&run.list.as_str())
            {
                continue;
            }
            let at = format!(
                "{} {} {}+{}",
                recorded.name, run.list, run.surface_mode, run.mf_eval_mode
            );
            let rows = rows_of(&file, run);
            let design = design_of(&recorded.name, run);
            let context = Context::new(&design).unwrap().with_thicknesses(&run.start);
            let free = free_variables(&context);
            let differences = Differences::default();
            let system = newton_system(&context, &rows, &free, &differences).unwrap();
            let scale = system
                .hessian
                .iter()
                .flatten()
                .fold(1e-12_f64, |m, v| m.max(v.abs()));
            for (c, &k) in free.iter().enumerate() {
                let h = 1e-5 * run.start[k].max(1.0);
                let at_step = |step: f64| {
                    let mut thicknesses = run.start.clone();
                    thicknesses[k] += step;
                    let there = context.with_thicknesses(&thicknesses);
                    newton_system(&there, &rows, &free, &differences)
                        .unwrap()
                        .gradient
                };
                let (up, down) = (at_step(h), at_step(-h));
                for a in 0..free.len() {
                    let slope = (up[a] - down[a]) / (2.0 * h);
                    worst.check((slope - system.hessian[a][c]).abs() / scale, || {
                        format!("{at}: column {c} row {a}")
                    });
                }
            }
            checked += 1;
            if checked >= 12 {
                break;
            }
        }
        if checked >= 12 {
            break;
        }
    }
    worst.report();
    assert!(checked >= 8);
}
