use super::*;
use std::sync::Mutex;
use tf_design::{Design, Layer};

// Count preparations of this test's input across all worker threads.
static OBSERVED: Mutex<Option<(usize, usize)>> = Mutex::new(None);

pub(super) fn record_preparation(operands: &[Operand]) {
    if let Some((address, count)) = OBSERVED.lock().unwrap().as_mut()
        && *address == operands.as_ptr() as usize
    {
        *count += 1;
    }
}

#[test]
fn parallel_row_blocks_prepare_the_operand_table_once() {
    let mut design = Design::new("Jacobian");
    design.front_layers.push(Layer::new("builtin:SiO2", 100.0));
    let context = Context::with_workers(&design, crate::Workers::for_run(Some(4))).unwrap();
    let rows: Vec<_> = (0..32)
        .map(|i| {
            Operand::from_value(&serde_json::json!({
                "id": i.to_string(), "type": "R", "enabled": true, "weight": 1,
                "lambdaStart": 550 + i, "aoi": 0, "target": 0.1
            }))
        })
        .collect();
    let evaluation = evaluate_in(&context, &rows);
    *OBSERVED.lock().unwrap() = Some((rows.as_ptr() as usize, 0));
    let result = jacobian(&context, &rows, &evaluation, &[0])
        .unwrap()
        .unwrap();
    assert_eq!(OBSERVED.lock().unwrap().take().unwrap().1, 1);
    assert_eq!(result.len(), rows.len());
    assert!(
        result
            .iter()
            .all(|row| row.len() == 1 && row[0].is_finite())
    );
}
