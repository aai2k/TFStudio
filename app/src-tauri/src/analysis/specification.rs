//! The Specification window's checks, as `evaluateQualifiers` of the JavaScript app gives them for
//! one design: the result of each qualifier of the request, worked out on the design with the
//! merit function's own rows (`tf_merit::qualifier_results`, held to the JavaScript's by that
//! crate's reference test). A design that has environments is judged environment by environment
//! by the renderer, which asks for each on the design that environment sees.

use serde_json::Value;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::qualifier_results;

/// The result of each of `payload.qualifiers` on `payload.design`, read at the default step where
/// `payload.coarse` is set and at each check's own Step otherwise.
pub(super) fn checks(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let qualifiers = payload.get("qualifiers").and_then(Value::as_array).ok_or("The payload has no qualifiers.")?;
    let coarse = payload.get("coarse").and_then(Value::as_bool).unwrap_or(false);
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    qualifier_results(&design, qualifiers, coarse).map(Value::Array).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use crate::analysis::evaluate;
    use serde_json::json;

    #[test]
    fn the_checks_answer_one_result_each_in_order() {
        let payload = json!({
            "design": {
                "name": "AR", "substrate": { "material": "builtin:BK7" },
                "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": 100.0 }], "backLayers": [],
            },
            "qualifiers": [
                { "enabled": true, "kind": "T_AT", "lambda": 550, "aoi": 0, "pol": "avg", "cmp": "ge", "target": 0.5 },
                { "enabled": true, "kind": "LAYER_COUNT", "cmp": "eq", "target": 1, "tol": 0 },
                { "enabled": false, "kind": "T_AT" },
            ],
            "coarse": true,
        });
        let answer = evaluate("qualifierChecks", payload, None).unwrap();
        let results = answer.as_array().unwrap();
        assert_eq!(results.len(), 3);
        assert_eq!(results[0]["pass"], true);
        assert_eq!(results[1]["value"], 1.0);
        assert_eq!(results[2]["summaryKey"], "disabled");
        assert!(evaluate("qualifierChecks", json!({ "qualifiers": [] }), None).is_err());
    }
}
