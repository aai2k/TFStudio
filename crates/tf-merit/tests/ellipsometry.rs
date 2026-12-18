use serde_json::json;
use tf_design::{Design, Layer};
use tf_merit::{Context, Differences, Operand, evaluate_in, fd_jacobian, jacobian, residuals};

fn coated_plate(mode: &str) -> Design {
    let mut design = Design::new("Coated plate");
    design.front_layers = vec![
        Layer::new("builtin:TiO2", 58.0),
        Layer::new("builtin:Ag", 14.0),
        Layer::new("builtin:SiO2", 89.0),
    ];
    design.back_layers = vec![
        Layer::new("builtin:MgF2", 91.0),
        Layer::new("builtin:TiO2", 41.0),
    ];
    design.surface_mode = Some(mode.into());
    design.mf_eval_mode = Some("total".into());
    design
}

fn block(name: &str) -> Operand {
    Operand::from_value(&json!({
        "type": "MCURVE", "id": name, "quantity": name, "weight": 2, "enabled": true,
        "aoi": 67, "side": "front", "sampleLambdas": [635, 490, 570, 490],
        "sampleTargets": [5, 85, 20, 85]
    }))
}

fn check_fit(ctx: &Context, operands: &[Operand], free: &[usize]) -> Vec<Vec<f64>> {
    let evaluation = evaluate_in(ctx, operands);
    let count = residuals(operands, &evaluation).unwrap().len();
    let analytic = jacobian(ctx, operands, &evaluation, free).unwrap().unwrap();
    let numeric = fd_jacobian(
        ctx,
        operands,
        free,
        count,
        &Differences {
            step_nm: 1e-4,
            min_nm: 0.0,
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(analytic.len(), count);
    for (r, (row, reference)) in analytic.iter().zip(numeric).enumerate() {
        assert_eq!(row.len(), free.len());
        for (c, (got, want)) in row.iter().zip(reference).enumerate() {
            assert!(
                (got - want).abs() < 2e-7 * want.abs().max(1.0),
                "row {r} column {c} got {got} expected {want}"
            );
        }
    }
    analytic
}

#[test]
fn measured_front_has_no_rear_thickness_slopes_in_total_mode() {
    let ctx = Context::new(&coated_plate("back_only")).unwrap();
    let slopes = check_fit(&ctx, &[block("PSI"), block("DEL")], &[0, 1]);
    assert_eq!(slopes, vec![vec![0.0; 2]; 8]);
}

#[test]
fn paired_blocks_share_values_but_keep_their_own_delta_sign_and_free_columns() {
    let ctx = Context::new(&coated_plate("both_independent")).unwrap();
    let mut reversed = block("DEL");
    reversed.id = "reversed".into();
    reversed.delta_convention = Some("reversed".into());
    let slopes = check_fit(&ctx, &[block("PSI"), block("DEL"), reversed], &[2, 0, 4]);
    for row in &slopes {
        assert_eq!(row[2], 0.0);
    }
    for i in 0..4 {
        for j in 0..2 {
            assert_eq!(slopes[i + 4][j], -slopes[i + 8][j]);
        }
    }
}

fn point(kind: &str) -> Operand {
    Operand::from_value(&json!({
        "type": kind, "id": kind, "weight": 1, "enabled": true, "target": 7,
        "lambdaStart": 550, "aoi": 60, "deltaConvention": "azzam"
    }))
}

#[test]
fn individual_rows_read_the_optimized_face_in_design_order() {
    let operands = ["PSI", "DEL", "TANPSI", "COSDEL"].map(point);
    for mode in ["back_only", "front_only", "symmetric", "both_independent"] {
        let ctx = Context::new(&coated_plate(mode)).unwrap();
        let slopes = check_fit(&ctx, &operands, &[1, 0]);
        assert!(slopes.iter().all(|row| row.iter().any(|d| d.abs() > 1e-8)));
    }
}

#[test]
fn an_expanded_measurement_reads_the_same_fixed_face_as_its_block() {
    let ctx = Context::new(&coated_plate("back_only")).unwrap();
    let mut measured = point("DEL");
    measured.measurement_side = Some("front".into());
    let mut front = coated_plate("front_only");
    front.mf_eval_mode = Some("side".into());
    let rows = [measured];
    assert_eq!(
        evaluate_in(&ctx, &rows).values,
        evaluate_in(&Context::new(&front).unwrap(), &rows).values
    );
    assert_eq!(check_fit(&ctx, &rows, &[0, 1]), vec![vec![0.0; 2]]);
}

#[test]
fn locked_absent_films_do_not_shift_measured_fit_columns() {
    let rows = [block("PSI"), block("DEL")];
    let mut d = coated_plate("both_independent");
    let expected = check_fit(&Context::new(&d).unwrap(), &rows, &[2, 0, 3, 1]);
    d.materials.get_or_insert_default().insert(
        "user:Odd".into(),
        json!({"formulaNum": 2, "coefficients": [4.0, 1.0]}),
    );
    let mut absent = Layer::new("user:Odd", 0.0);
    absent.locked = Some(true);
    d.front_layers.insert(0, absent.clone());
    d.front_layers.insert(2, absent);
    let ctx = Context::new(&d).unwrap();
    assert_eq!(check_fit(&ctx, &rows, &[4, 1, 5, 3]), expected);
    // The derivative of the absent film itself still requires its index.
    let evaluation = evaluate_in(&ctx, &rows);
    assert!(jacobian(&ctx, &rows, &evaluation, &[0, 1, 3, 4]).is_err());
    d.front_layers[0].material = Some("builtin:MgF2".into());
    let ctx = Context::new(&d).unwrap();
    let evaluation = evaluate_in(&ctx, &rows);
    let slopes = jacobian(&ctx, &rows, &evaluation, &[0]).unwrap().unwrap();
    assert!(slopes.iter().any(|row| row[0].abs() > 1e-8));
}

#[test]
fn an_absent_material_outside_its_range_does_not_invalidate_a_measurement() {
    let mut d = coated_plate("front_only");
    let rows = [block("PSI"), block("DEL")];
    let expected = evaluate_in(&Context::new(&d).unwrap(), &rows);
    d.materials.get_or_insert_default().insert(
        "user:Odd".into(),
        json!({"formulaNum": 2, "coefficients": [4.0, 1.0]}),
    );
    d.front_layers.insert(0, Layer::new("user:Odd", 0.0));
    let actual = evaluate_in(&Context::new(&d).unwrap(), &rows);
    assert!(!actual.has_errors());
    assert_eq!(actual.values, expected.values);
    d.front_layers[0].thickness_nm = Some(50.0);
    assert!(evaluate_in(&Context::new(&d).unwrap(), &rows).has_errors());
}
