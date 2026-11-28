use std::sync::Arc;

use serde_json::{Value, json};
use tf_materials::Catalogs;

use super::design::{bad_value, options};
use super::{CallResult, error};

mod export;
mod fit;
mod records;

pub(super) use fit::{Snapshot, snapshot};
pub(super) use records::record as curve_record;
pub(super) use records::{Curve as MeasuredCurve, curve_list};

const SPECTRA: &str = "measuredCurves";
const ELLIPSOMETRY: &str = "measuredEllipsometry";

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "addMeasuredCurves" => records::add(args),
        "exportMeasuredCurves" => export::save(args),
        "fitMeasured" => fit::apply(args, catalogs),
        _ => Err(error(format!("Unknown measured operation '{name}'"))),
    }
}

pub(super) fn check(
    call: &str,
    option: &str,
    value: Option<&Value>,
    valid: bool,
    takes: &str,
) -> Result<(), Value> {
    if valid {
        return Ok(());
    }
    Err(value.map_or_else(
        || json!({ "code": "badValue", "fields": { "call": call, "option": option, "takes": takes },
            "message": format!("{call}: {option} is {takes}, not undefined") }),
        |value| bad_value(call, option, takes, value),
    ))
}

fn design<'a>(args: &'a [Value], call: &str) -> Result<&'a Value, Value> {
    args.first()
        .filter(|design| design.is_object())
        .ok_or_else(|| error(format!("{call}: give a design object")))
}
