use serde::Deserialize;
use serde_json::{Map, Value};

pub(super) struct Catalog {
    pub instructions: String,
    pub method: String,
    pub tools: Vec<Value>,
    pub names: String,
}

impl Catalog {
    pub fn load(live: bool) -> Result<Self, serde_json::Error> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Snapshot {
            instructions: String,
            method: String,
            tools: Vec<Value>,
            live_instructions: String,
            live_tools: Vec<Value>,
            apply_to_app: Map<String, Value>,
        }
        let Snapshot {
            mut instructions,
            method,
            mut tools,
            live_instructions,
            live_tools,
            apply_to_app,
        } = serde_json::from_str(include_str!("legacy.json"))?;
        for additions in [
            include_str!("standalone-optics.json"),
            include_str!("appearance.json"),
        ] {
            tools.extend(serde_json::from_str::<Vec<Value>>(additions)?);
        }
        instructions.push_str("\nUse antireflectionLimit for empirical broadband AR estimates in percent and tiltedAdmittances for individual material admittances. Both work without a design.");
        instructions.push_str("\nUse renderAppearance for a PNG of a design. Omit path unless the user asks for a saved file. listAppearanceCoatings gives the built-in ids for face assignments.");
        if live {
            instructions.push('\n');
            instructions.push_str(&live_instructions);
            for tool in &mut tools {
                if let Some(property) = tool["name"]
                    .as_str()
                    .and_then(|name| apply_to_app.get(name))
                {
                    tool["inputSchema"]["properties"]["applyToApp"] = property.clone();
                }
            }
            tools.extend(live_tools);
        }
        let names = tools
            .iter()
            .filter_map(|tool| tool["name"].as_str())
            .collect::<Vec<_>>()
            .join(", ");
        Ok(Self {
            instructions,
            method,
            tools,
            names,
        })
    }

    pub fn find(&self, name: &str) -> Option<&Value> {
        self.tools
            .iter()
            .find(|tool| tool["name"] == name)
            .map(|tool| &tool["inputSchema"])
    }
}

pub(super) fn integer(value: &Value) -> bool {
    value.as_f64().is_some_and(|number| number.fract() == 0.0)
}

fn has_type(value: &Value, name: &str) -> bool {
    match name {
        "object" => value.is_object(),
        "array" => value.is_array(),
        "string" => value.is_string(),
        "number" => value.is_number(),
        "integer" => integer(value),
        "boolean" => value.is_boolean(),
        "null" => value.is_null(),
        _ => false,
    }
}

pub(super) fn problem(schema: &Value, value: &Value, at: &str) -> Option<String> {
    let types: Vec<_> = match &schema["type"] {
        Value::String(name) => vec![name.as_str()],
        Value::Array(names) => names.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    if !types.is_empty() && !types.iter().any(|name| has_type(value, name)) {
        return Some(format!("{at} is {}, not {value}", types.join(" or ")));
    }
    if let Some(choices) = schema["enum"].as_array()
        && !choices.iter().any(|choice| {
            choice == value || choice.as_f64().is_some_and(|n| value.as_f64() == Some(n))
        })
    {
        let choices = choices
            .iter()
            .map(|choice| {
                choice
                    .as_str()
                    .map_or_else(|| choice.to_string(), str::to_owned)
            })
            .collect::<Vec<_>>();
        return Some(format!(
            "{at} is one of {}, not {value}",
            choices.join(", ")
        ));
    }
    if let Some(object) = value.as_object() {
        return object_problem(schema, object, at);
    }
    if let Some(items) = value.as_array()
        && let Some(inner) = schema.get("items")
    {
        return items
            .iter()
            .enumerate()
            .find_map(|(index, value)| problem(inner, value, &format!("{at}[{index}]")));
    }
    None
}

fn object_problem(schema: &Value, object: &Map<String, Value>, at: &str) -> Option<String> {
    if let Some(missing) = schema["required"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .find(|key| !object.contains_key(*key))
    {
        return Some(format!("{at}.{missing} is required"));
    }
    let properties = &schema["properties"];
    if schema["additionalProperties"] == false
        && let Some(unknown) = object.keys().find(|key| properties.get(*key).is_none())
    {
        let names = properties
            .as_object()
            .into_iter()
            .flat_map(|map| map.keys().map(String::as_str))
            .collect::<Vec<_>>();
        let names = if names.is_empty() {
            "none".into()
        } else {
            names.join(", ")
        };
        return Some(format!(
            "{at}.{unknown} is not an argument here; the arguments are {names}"
        ));
    }
    object.iter().find_map(|(key, value)| {
        let inner = properties
            .get(key)
            .unwrap_or(&schema["additionalProperties"]);
        inner.as_object()?;
        problem(inner, value, &format!("{at}.{key}"))
    })
}
