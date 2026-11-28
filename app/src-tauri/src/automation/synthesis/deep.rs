use super::{error, options};
use serde_json::Value;
use tf_synth::DeepMethod;

fn count(value: &Value) -> Option<usize> {
    value
        .as_f64()
        .filter(|number| *number < usize::MAX as f64)
        .map(|number| number.floor() as usize)
}

pub(super) fn method(input: Option<&Value>) -> Result<DeepMethod, Value> {
    let mut method = DeepMethod::DEFAULT;
    let Some(input) = input else {
        return Ok(method);
    };
    let Some(sections) = options(
        "Deep Synthesis method",
        Some(input),
        &["comb", "ge", "race", "search", "refine"],
    )?
    else {
        return Err(error("Deep Synthesis method must be an object"));
    };
    if let Some(comb) = sections.get("comb") {
        method.comb = comb
            .as_bool()
            .ok_or_else(|| error("Deep Synthesis method.comb must be true or false"))?;
    }
    macro_rules! section {
        ($name:ident { $($key:literal => $field:ident : $parse:expr),+ $(,)? }) => {
            if let Some(input) = sections.get(stringify!($name)) {
                let path = concat!("Deep Synthesis method.", stringify!($name));
                let fields = options(path, Some(input), &[$($key),+])?
                    .ok_or_else(|| error(format!("{path} must be an object")))?;
                $(if let Some(value) = fields.get($key) {
                    method.$name.$field = ($parse)(value)
                        .ok_or_else(|| error(format!("{path}.{} has an invalid value", $key)))?;
                })+
            }
        };
    }
    section!(ge {
        "outer" => outer: Value::as_bool,
        "pairs" => pairs: Value::as_bool,
        "cycle" => cycle: Value::as_bool,
        "patience" => patience: count,
        "retries" => retries: count,
        "keepPatience" => keep_patience: count,
    });
    section!(race {
        "first" => first: count,
        "eta" => eta: count,
        "rungs" => rungs: count,
        "keep" => keep: count,
    });
    section!(search {
        "rounds" => rounds: count,
        "children" => children: count,
        "rrt" => rrt: Value::as_f64,
        "segment" => segment: count,
        "stall" => stall: count,
        "combStall" => comb_stall: count,
        "stale" => stale: count,
        "scoreBest" => score_best: Value::as_f64,
        "scoreBetter" => score_better: Value::as_f64,
        "scoreAccepted" => score_accepted: Value::as_f64,
        "react" => react: Value::as_f64,
    });
    section!(refine {
        "maxIter" => max_iter: count,
        "plateau" => plateau: count,
        "plateauGain" => plateau_gain: Value::as_f64,
    });
    Ok(method)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn deep_method_uses_native_defaults_with_the_legacy_section_names() {
        let result = method(Some(&json!({ "search": { "rounds": 2, "children": 3 } }))).unwrap();
        assert_eq!((result.search.rounds, result.search.children), (2, 3));
        assert_eq!(result.ge, DeepMethod::DEFAULT.ge);
        assert!(method(Some(&json!({ "search": { "unknown": 3 } }))).is_err());
    }
}
