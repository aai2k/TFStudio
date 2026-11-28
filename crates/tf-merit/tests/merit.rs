//! The merit function against the JavaScript app's, on every design of its test corpus
//! (recorded by `tools/reference/merit.mjs`): the value of each row, where a worst-case row
//! found its extremum, the sample counts the design's fringes give, the merit (MF), the
//! optical merit (OMF), the weight sum it is normalized by, each row's unit scale and share.
//!
//! Four lists of rows are scored on each design: the rows the design file holds, one row
//! of each kind this crate evaluates set in the several ways a row can be set, the same
//! without the rows that read a wavelength, and rows that cannot be scored. A row of a kind this crate does not evaluate yet is left out of the
//! comparison, with the merit and the shares of any list that holds one.

mod common;

use common::{Worst, data, design_file, relative};
use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_merit::{
    Context, Kind, Operand, RowError, calc_mf, calc_omf, contributions, evaluate_in,
    operand_sample_lambdas, residual_scales, weight_denominator, with_fringe_sample_counts,
};

#[derive(Deserialize)]
struct File {
    lists: Lists,
    grids: Vec<Grid>,
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
struct Lists {
    good: Vec<Value>,
    plain: Vec<Value>,
    errors: Vec<Value>,
    phase: Vec<Value>,
    ellipsometry: Vec<Value>,
    color: Vec<Value>,
    dominant: Vec<Value>,
    complementary: Vec<Value>,
    cct: Vec<Value>,
}

#[derive(Deserialize)]
struct Grid {
    row: Value,
    lambdas: Vec<f64>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    list: String,
    fringe: bool,
    rows: Option<Vec<Value>>,
    values: Vec<Option<f64>>,
    errors: Vec<bool>,
    extremum_lambdas: Vec<Option<f64>>,
    band_levels: Vec<Option<f64>>,
    mf: Option<f64>,
    omf: Option<f64>,
    denominator: Option<f64>,
    scales: Vec<f64>,
    shares: Vec<Option<f64>>,
    counts: Option<Vec<[Option<f64>; 2]>>,
}

/// Whether row `i` is, or reads through the rows it names, one whose kind `is` accepts.
fn reads(rows: &[Operand], i: usize, seen: &mut Vec<usize>, is: &dyn Fn(&Kind) -> bool) -> bool {
    if is(&rows[i].kind) {
        return true;
    }
    if seen.contains(&i) {
        return false;
    }
    seen.push(i);
    let op = &rows[i];
    [&op.ref_id, &op.ref_id1, &op.ref_id2]
        .into_iter()
        .flatten()
        .filter_map(|id| rows.iter().rposition(|r| &r.id == id))
        .any(|j| reads(rows, j, seen, is))
}

fn reads_unevaluated(rows: &[Operand], i: usize, seen: &mut Vec<usize>) -> bool {
    reads(rows, i, seen, &|kind| matches!(kind, Kind::NotEvaluatedYet))
}

fn merit_of(mf: f64) -> Option<f64> {
    mf.is_finite().then_some(mf)
}

#[test]
fn the_grids_of_the_rows_are_the_javascript_apps() {
    let file: File = data("merit.json");
    for grid in &file.grids {
        let op = Operand::from_value(&grid.row);
        let got = operand_sample_lambdas(&op);
        assert_eq!(got, grid.lambdas, "{}", op.id);
    }
    assert!(file.grids.len() >= 16);
}

#[test]
fn every_list_of_rows_scores_on_every_design_as_the_javascript_app_scores_it() {
    let file: File = data("merit.json");
    let mut value = Worst::new("row value", 1e-9);
    // The wavelength of an extremum is found to about 1e-6 nm where the curve bends sharply. At
    // a flat one, such as the lowest A of a nearly lossless coating or the top of a broad band,
    // where g = 1/P changes by rounding error over a stretch of wavelength, the two programs
    // settle on different points of it, up to 1e-4 nm apart in the corpus; the value there
    // agrees to 1e-12 whichever they settle on. The tolerance is 1e-3 nm.
    let mut wavelength = Worst::new("wavelength row, nm", 1e-5);
    let mut extremum_wavelength = Worst::new("extremum wavelength, nm", 1e-3);
    let mut band_level = Worst::new("band level of a delay flatness row", 1e-9);
    let mut worst_case = Worst::new("worst-case value", 1e-9);
    let mut merit = Worst::new("merit", 1e-9);
    let mut merit_with_wavelengths = Worst::new("merit with wavelength rows", 1e-7);
    let mut denominator = Worst::new("weight sum", 1e-12);
    let mut share = Worst::new("share of the merit", 1e-9);
    let mut scale = Worst::new("unit scale", 0.0);
    let (mut runs, mut rows_compared, mut merits_compared) = (0, 0, 0);
    for recorded in &file.designs {
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        let context = Context::new(&design).unwrap();
        for run in &recorded.runs {
            let at = format!(
                "{} {}{}",
                recorded.name,
                run.list,
                if run.fringe { " (fringes)" } else { "" }
            );
            let rows: Vec<Operand> = match run.list.as_str() {
                "own" => run.rows.as_ref().unwrap().iter(),
                "good" => file.lists.good.iter(),
                "plain" => file.lists.plain.iter(),
                "phase" => file.lists.phase.iter(),
                "ellipsometry" => file.lists.ellipsometry.iter(),
                "color" => file.lists.color.iter(),
                "dominant" => file.lists.dominant.iter(),
                "complementary" => file.lists.complementary.iter(),
                "cct" => file.lists.cct.iter(),
                _ => file.lists.errors.iter(),
            }
            .map(Operand::from_value)
            .collect();
            let rows = if run.fringe {
                with_fringe_sample_counts(&rows, &context)
            } else {
                rows
            };
            if let Some(counts) = &run.counts {
                for (op, want) in rows.iter().zip(counts) {
                    if op.kind == Kind::NotEvaluatedYet {
                        continue;
                    }
                    assert_eq!([op.band_points, op.ramp_points], *want, "{at}: {}", op.id);
                }
            }
            let result = evaluate_in(&context, &rows);
            runs += 1;
            let mut all_evaluated = true;
            for (i, op) in rows.iter().enumerate() {
                if reads_unevaluated(&rows, i, &mut Vec::new()) {
                    all_evaluated &= !op.enabled;
                    assert!(
                        !op.enabled || result.errors[i].is_some(),
                        "{at}: {} has a value",
                        op.id
                    );
                    continue;
                }
                rows_compared += 1;
                assert_eq!(
                    result.errors[i].is_some(),
                    run.errors[i],
                    "{at}: {} error {:?}",
                    op.id,
                    result.errors[i]
                );
                assert_eq!(
                    result.values[i].is_some(),
                    run.values[i].is_some(),
                    "{at}: {}",
                    op.id
                );
                if let (Some(got), Some(want)) = (result.values[i], run.values[i]) {
                    // A wavelength, or a row computed from one, is found to about a millionth
                    // of a nanometre; a worst-case value is read at that wavelength.
                    let in_nm = reads(&rows, i, &mut Vec::new(), &|k| {
                        matches!(k, Kind::ArgWave { .. })
                    });
                    let at_extremum = reads(&rows, i, &mut Vec::new(), &|k| {
                        matches!(k, Kind::WorstCase { .. } | Kind::LogWorstCase { .. })
                    });
                    if in_nm {
                        wavelength.check((got - want).abs(), || format!("{at}: {}", op.id));
                    } else if at_extremum {
                        worst_case.check(relative_floor(got, want), || format!("{at}: {}", op.id));
                    } else {
                        value.check(relative_floor(got, want), || format!("{at}: {}", op.id));
                    }
                }
                if let (Some(got), Some(want)) =
                    (result.extremum_lambdas_nm[i], run.extremum_lambdas[i])
                {
                    extremum_wavelength.check((got - want).abs(), || format!("{at}: {}", op.id));
                } else {
                    assert_eq!(
                        result.extremum_lambdas_nm[i].is_some(),
                        run.extremum_lambdas[i].is_some(),
                        "{at}: {} extremum",
                        op.id
                    );
                }
                assert_eq!(
                    result.band_levels[i].is_some(),
                    run.band_levels[i].is_some(),
                    "{at}: {} band level",
                    op.id
                );
                if let (Some(got), Some(want)) = (result.band_levels[i], run.band_levels[i]) {
                    band_level.check(relative_floor(got, want), || format!("{at}: {}", op.id));
                }
            }
            for (i, got) in residual_scales(&rows).into_iter().enumerate() {
                if !reads_unevaluated(&rows, i, &mut Vec::new()) {
                    scale.check((got - run.scales[i]).abs(), || {
                        format!("{at}: {}", rows[i].id)
                    });
                }
            }
            if !all_evaluated {
                continue;
            }
            merits_compared += 1;
            let mf = merit_of(calc_mf(&rows, &result, false));
            let omf = merit_of(calc_omf(&rows, &result));
            assert_eq!(
                mf.is_some(),
                run.mf.is_some(),
                "{at}: merit {mf:?} against {:?}",
                run.mf
            );
            assert_eq!(omf.is_some(), run.omf.is_some(), "{at}: optical merit");
            // A merit that holds a wavelength row agrees to the 1e-6 nm the wavelength is found to.
            let merit_check = if run.list == "good" {
                &mut merit_with_wavelengths
            } else {
                &mut merit
            };
            if let (Some(got), Some(want)) = (mf, run.mf) {
                merit_check.check(relative(got, want), || format!("{at}: MF"));
            }
            if let (Some(got), Some(want)) = (omf, run.omf) {
                merit_check.check(relative(got, want), || format!("{at}: OMF"));
            }
            if let Some(want) = run.denominator {
                let got = weight_denominator(&rows, &result, false);
                denominator.check((got - want).abs(), || at.clone());
            }
            for (i, got) in contributions(&rows, &result, false).into_iter().enumerate() {
                assert_eq!(
                    got.is_some(),
                    run.shares[i].is_some(),
                    "{at}: {} share",
                    rows[i].id
                );
                if let (Some(got), Some(want)) = (got, run.shares[i]) {
                    share.check((got - want).abs(), || format!("{at}: {}", rows[i].id));
                }
            }
        }
    }
    for worst in [
        &value,
        &worst_case,
        &wavelength,
        &extremum_wavelength,
        &band_level,
        &merit,
        &merit_with_wavelengths,
        &denominator,
        &share,
        &scale,
    ] {
        worst.report();
    }
    println!("  {runs} runs, {rows_compared} rows, {merits_compared} merits");
    assert!(runs >= 80 && merits_compared >= 60);
}

/// The rows that cannot be scored have the errors the JavaScript app gives them, in kind.
#[test]
fn rows_that_cannot_be_scored_say_why() {
    let file: File = data("merit.json");
    let rows: Vec<Operand> = file.lists.errors.iter().map(Operand::from_value).collect();
    let design = Design::new("bare");
    let result = evaluate_in(&Context::new(&design).unwrap(), &rows);
    let why = |id: &str| {
        let i = rows.iter().position(|r| r.id == id).unwrap();
        result.errors[i].clone()
    };
    assert_eq!(why("tav"), None);
    for id in ["loopa", "loopb", "gap", "readsoff", "readsblnk"] {
        assert_eq!(why(id), Some(RowError::ReferenceUnavailable), "{id}");
    }
    assert_eq!(why("unknown"), Some(RowError::UnknownType("QQQ".into())));
    assert_eq!(
        why("readsunknown"),
        Some(RowError::UnknownType("QQQ".into()))
    );
    assert_eq!(why("off"), None);
    assert_eq!(why("blnk"), None);
    assert!(calc_mf(&rows, &result, false).is_infinite());
}

/// `|a - b|` over the larger of `|b|` and a millionth: a value of T, R or A that is
/// rounding noise is compared by its difference, not by the ratio of two small numbers.
fn relative_floor(a: f64, b: f64) -> f64 {
    (a - b).abs() / b.abs().max(1e-6)
}
