use super::{error, whole};
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Default)]
pub(super) struct History<'a> {
    pub generation: u32,
    pub steps: u32,
    pub best_merit: Option<f64>,
    pub elapsed_ms: f64,
    pub has_rows: bool,
    pub trend_iteration: u32,
    rows: &'a [Value],
}

impl<'a> History<'a> {
    pub fn read(method: &str, value: &'a Value) -> Result<Self, Value> {
        if value.is_null() {
            return Ok(Self::default());
        }
        let fields = value
            .as_object()
            .ok_or_else(|| error("synthesize: history is an object"))?;
        let known: &[&str] = match method {
            "ge" => &["genNum", "geSteps", "bestMF", "elapsedMs", "hasRows"],
            "structural" => &["genNum", "hasRows", "elapsedMs", "trendIter"],
            _ => &[],
        };
        if method != "needle"
            && let Some(key) = fields.keys().find(|key| !known.contains(&key.as_str()))
        {
            return Err(error(format!("synthesize: unknown history field '{key}'")));
        }
        let count = |key: &str| {
            fields.get(key).map_or(Ok(0), |value| {
                whole(value, 0, u32::MAX as usize)
                    .map(|number| number as u32)
                    .ok_or_else(|| {
                        error(format!(
                            "synthesize: history.{key} is a whole number of 0 or more"
                        ))
                    })
            })
        };
        let elapsed_ms = fields.get("elapsedMs").map_or(Ok(0.0), |value| {
            value
                .as_f64()
                .filter(|ms| *ms >= 0.0 && Duration::try_from_secs_f64(ms / 1000.0).is_ok())
                .ok_or_else(|| error("synthesize: history.elapsedMs is a time in ms of 0 or more"))
        })?;
        let best_merit = fields
            .get("bestMF")
            .map(|value| {
                value
                    .as_f64()
                    .ok_or_else(|| error("synthesize: history.bestMF is a merit"))
            })
            .transpose()?;
        let has_rows = if method == "needle" {
            false
        } else {
            fields.get("hasRows").map_or(Ok(false), |value| {
                value
                    .as_bool()
                    .ok_or_else(|| error("synthesize: history.hasRows is true or false"))
            })?
        };
        let rows = if method == "needle" {
            fields.get("rows").map_or(Ok([].as_slice()), |value| {
                value
                    .as_array()
                    .map(Vec::as_slice)
                    .ok_or_else(|| error("synthesize: history.rows is a list of generation rows"))
            })?
        } else {
            &[]
        };
        Ok(Self {
            generation: count("genNum")?,
            steps: if method == "ge" { count("geSteps")? } else { 0 },
            best_merit,
            elapsed_ms,
            has_rows,
            trend_iteration: if method == "structural" {
                count("trendIter")?
            } else {
                0
            },
            rows,
        })
    }

    pub fn continue_row(&self, row: &mut Value, elapsed: Duration) {
        if let Some(number) = row["genNum"].as_u64() {
            row["genNum"] = json!(u64::from(self.generation) + number);
        }
        row["tMs"] = json!(self.elapsed_ms + elapsed.as_secs_f64() * 1000.0);
    }

    pub fn shows_final_winner(&self, row: &Value) -> bool {
        row["final"] == true
            && self.rows.iter().any(|previous| {
                previous["mf"]
                    .as_f64()
                    .zip(row["mf"].as_f64())
                    .is_some_and(|(before, after)| (before - after).abs() < 1e-12)
                    && previous["frontSnap"] == row["frontSnap"]
                    && previous["backSnap"] == row["backSnap"]
            })
    }
}
