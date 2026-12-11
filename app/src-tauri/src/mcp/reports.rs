mod files;
mod optics;
mod production;

use serde_json::{Value, json};

pub(super) use files::file;
pub(super) use optics::{antireflection_limit, tilted_admittances};

pub(super) fn adapt(name: &str, raw: Value, values: bool) -> Value {
    match name {
        "processSteps" | "monitorWorksheet" | "needleProfile" | "pulseAnalysis"
        | "inhomogeneities" | "roughness" => production::adapt(name, raw, values),
        _ => optics::adapt(name, raw, values),
    }
}

pub(super) fn array(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

pub(super) fn take(value: &mut Value, key: &str) -> Value {
    value
        .as_object_mut()
        .and_then(|fields| fields.shift_remove(key))
        .unwrap_or(Value::Null)
}

pub(super) fn merge(mut target: Value, source: Value) -> Value {
    if let (Value::Object(target), Value::Object(source)) = (&mut target, source) {
        target.extend(source);
    }
    target
}

pub(super) fn range(xs: &[Value], count: &str) -> Value {
    let mut out = json!({ (count): xs.len() });
    if let Some((start, end)) = xs.first().zip(xs.last()) {
        out["from"] = start.clone();
        out["to"] = end.clone();
    }
    out
}

pub(super) fn per_environment(
    env_all: bool,
    mut result: Value,
    mut answer: impl FnMut(Value) -> Result<Value, String>,
) -> Result<Value, String> {
    if !env_all {
        return answer(result);
    }
    let Value::Array(environments) = take(&mut result, "environments") else {
        return Err("the calculation returned no environment results".into());
    };
    let results = environments.into_iter().map(|mut one| {
        let metadata = json!({"number": take(&mut one, "number"), "id": take(&mut one, "id"), "name": take(&mut one, "name")});
        answer(one).map(|answer| merge(metadata, answer))
    }).collect::<Result<Vec<_>, _>>()?;
    Ok(json!({"environments": results}))
}

fn counted(raw: &mut Value, field: &str, count: &str, values: bool) {
    raw[count] = json!(array(&raw[field]).len());
    if !values {
        take(raw, field);
    }
}

fn items<'a>(raw: &'a mut Value, field: &str) -> impl Iterator<Item = &'a mut Value> {
    raw.get_mut(field)
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
}

#[derive(Default)]
struct Stats {
    min: Option<(usize, f64)>,
    max: Option<(usize, f64)>,
    sum: f64,
    count: usize,
}

impl Stats {
    fn of(values: &Value) -> Self {
        let mut stats = Self::default();
        for (i, n) in array(values)
            .iter()
            .enumerate()
            .filter_map(|(i, value)| value.as_f64().map(|n| (i, n)))
        {
            if stats.min.is_none_or(|(_, min)| n < min) {
                stats.min = Some((i, n));
            }
            if stats.max.is_none_or(|(_, max)| n > max) {
                stats.max = Some((i, n));
            }
            stats.sum += n;
            stats.count += 1;
        }
        stats
    }

    fn mean(&self) -> Option<f64> {
        (self.count > 0).then(|| self.sum / self.count as f64)
    }

    fn min(&self) -> Option<f64> {
        self.min.map(|(_, n)| n)
    }
    fn max(&self) -> Option<f64> {
        self.max.map(|(_, n)| n)
    }

    fn view(&self) -> Value {
        json!({"mean": self.mean(), "min": self.min(), "max": self.max()})
    }
}

fn at(xs: &Value, point: Option<(usize, f64)>) -> Option<&Value> {
    point.and_then(|(index, _)| array(xs).get(index))
}

fn extremes(xs: &Value, values: &Value) -> Value {
    let stats = Stats::of(values);
    json!({"min": stats.min(), "max": stats.max(), "minAt": at(xs, stats.min), "maxAt": at(xs, stats.max)})
}
