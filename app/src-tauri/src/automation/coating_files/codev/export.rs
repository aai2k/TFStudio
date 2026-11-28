use std::sync::Arc;

use serde_json::{Value, json};
use tf_design::{Design, Layer};
use tf_materials::Catalogs;
use tf_optics::wavelength_grid_up_to;

use super::super::super::parse_design;
use super::super::{Options, Side, file_exists, file_path, refusal, require_resolved, write_text};
use super::{
    CallResult, MAX_ANGLES, MAX_LAYERS, MAX_WAVELENGTHS, ParseResult, VALUES_PER_COMMAND, error,
};

mod catalog;
use catalog::Catalog;

const CALL: &str = "saveCodevCoating";
const WL_DIGITS: usize = 4;
const THICKNESS_DIGITS: usize = 4;

struct ExportSettings<'a> {
    title: &'a str,
    save_name: &'a str,
    wavelength_range: WavelengthRange,
    angles: Vec<f64>,
    reference: f64,
}

impl<'a> ExportSettings<'a> {
    fn read(options: &Options<'a>, raw: &'a Value) -> Result<Self, Value> {
        let name = raw["name"].as_str().unwrap_or_default();
        let title = options.choose("title", name, "the title of the stack", Value::as_str)?;
        let save_name = options.choose(
            "saveName",
            name,
            "the name SAV saves the .mul under",
            Value::as_str,
        )?;
        let wavelength_range = WavelengthRange::read(options)?;
        let angles = options.choose(
            "angles",
            vec![0.0],
            "a list of angles of incidence in degrees, 0 or more and below 90",
            |value| {
                let angles = value.as_array().filter(|angles| !angles.is_empty())?;
                angles
                    .iter()
                    .map(|angle| angle.as_f64().filter(|a| (0.0..90.0).contains(a)))
                    .collect()
            },
        )?;
        let default_reference = raw["referenceWavelength"]
            .as_f64()
            .filter(|nm| *nm != 0.0)
            .unwrap_or(550.0);
        let reference = options.choose(
            "wavelength",
            default_reference,
            "a wavelength in nm above 0",
            |value| value.as_f64().filter(|nm| *nm > 0.0 && nm.is_finite()),
        )?;
        if !(reference.is_finite() && reference > 0.0) {
            return Err(super::super::bad_value(
                CALL,
                "wavelength",
                "a wavelength in nm above 0",
                raw.get("referenceWavelength"),
            ));
        }
        Ok(Self {
            title,
            save_name,
            wavelength_range,
            angles,
            reference,
        })
    }
}

struct WavelengthRange {
    start_nm: f64,
    end_nm: f64,
    step_nm: f64,
}

impl WavelengthRange {
    fn read(options: &Options<'_>) -> Result<Self, Value> {
        let from = options.get("from").cloned().unwrap_or(json!(400));
        let to = options.get("to").cloned().unwrap_or(json!(800));
        let Some((start, end)) = from
            .as_f64()
            .zip(to.as_f64())
            .filter(|(start, end)| *start > 0.0 && start < end)
        else {
            return Err(refusal(
                "wavelengthRange",
                json!({"call": CALL, "from": from, "to": to}),
                format!("{CALL}: from and to are wavelengths in nm, 0 < from < to"),
            ));
        };
        Ok(Self {
            start_nm: start,
            end_nm: end,
            step_nm: options.positive("step", 10.0, "a wavelength step in nm above 0")?,
        })
    }

    /// Enforce the CODE V wavelength limit before allocating the analysis grid.
    fn grid(&self) -> Result<Vec<f64>, Value> {
        wavelength_grid_up_to(self.start_nm, self.end_nm, self.step_nm, MAX_WAVELENGTHS).map_err(|_| {
        let count = (((self.end_nm - self.start_nm) / self.step_nm - 1e-6).ceil() as usize).saturating_add(1);
        error(format!("{CALL}: {count} wavelengths: CODE V takes up to {MAX_WAVELENGTHS}. Use a larger step or a shorter range."))
    })
    }
}

pub(in crate::automation::coating_files) fn save(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let path = file_path(CALL, args.get(1))?;
    let options = Options::new(
        CALL,
        args.get(2),
        &[
            "title",
            "saveName",
            "from",
            "to",
            "step",
            "angles",
            "wavelength",
            "side",
            "overwrite",
        ],
    )?;
    let raw = args.first().unwrap_or(&Value::Null);
    let settings = ExportSettings::read(&options, raw)?;
    let side = options.side(raw)?;
    let design = parse_design(raw, catalogs)?;
    let layers = side_layers(&design, side);
    if layers.is_empty() {
        let side = side.name();
        return Err(refusal(
            "emptySide",
            json!({"call": CALL, "side": side}),
            format!("{CALL}: the {side} has no layers"),
        ));
    }
    require_resolved(&design)?;
    let wavelengths = settings.wavelength_range.grid()?;
    let overwrite = options.choose("overwrite", false, "true or false", Value::as_bool)?;
    if !overwrite && path.exists() {
        return Err(file_exists(CALL, &path));
    }
    let (text, warnings) = serialize(&design, side, &layers, &settings, &wavelengths)
        .map_err(|reason| error(format!("{CALL}: {reason}")))?;
    write_text(CALL, &path, overwrite, &text)?;
    Ok(json!(warnings))
}

fn side_layers(design: &Design, side: Side) -> Vec<&Layer> {
    let mut layers: Vec<_> = if side == Side::Front {
        &design.front_layers
    } else {
        &design.back_layers
    }
    .iter()
    .filter(|layer| layer.is_present())
    .collect();
    if side == Side::Back {
        layers.reverse();
    }
    layers
}

fn serialize(
    design: &Design,
    side: Side,
    layers: &[&Layer],
    settings: &ExportSettings<'_>,
    wavelengths: &[f64],
) -> ParseResult<(String, Vec<String>)> {
    for (kind, count, limit) in [
        ("layers", layers.len(), MAX_LAYERS),
        ("angles", settings.angles.len(), MAX_ANGLES),
    ] {
        if count > limit {
            return Err(format!("{count} {kind}: CODE V takes up to {limit}."));
        }
    }
    let mut catalog = Catalog::new(design, wavelengths);
    let incident_id = if side == Side::Front {
        design.incident_medium()
    } else {
        design.exit_medium()
    };
    let incident = catalog.reference(incident_id, Some("incident medium"))?;
    let rows = layers
        .iter()
        .map(|layer| {
            let thickness = fixed(layer.thickness_nm(), THICKNESS_DIGITS);
            let code = if layer.locked.unwrap_or(false) {
                100
            } else {
                0
            };
            let index = catalog.reference(layer.material.as_deref().unwrap_or_default(), None)?;
            Ok(format!("COA {thickness} {code} {index}"))
        })
        .collect::<ParseResult<Vec<_>>>()?;
    let substrate = catalog.reference(&design.substrate.material, Some("substrate"))?;
    let title = title(settings.title);
    let mut lines = vec![
        format!("! {title}"),
        "! Written by TFStudio. Layers run from the incident medium to the substrate,".to_owned(),
        "! thicknesses are physical, in nm. SAV at the end writes the .mul file.".to_owned(),
        "MUL".to_owned(),
        "MDA".to_owned(),
        "PHT Y".to_owned(),
        format!("TIT '{title}'"),
    ];
    catalog.write(&mut lines);
    lines.push(format!("INC {incident}"));
    lines.extend(rows);
    lines.push(format!("SUB {substrate}"));
    for chunk in wavelengths.chunks(VALUES_PER_COMMAND) {
        wrapped(
            &mut lines,
            "WL",
            formatted(chunk.iter().copied(), WL_DIGITS),
        );
    }
    let reference = fixed(settings.reference, WL_DIGITS);
    let angles = formatted(settings.angles.iter().copied(), WL_DIGITS).join(" ");
    lines.extend([
        format!("REF {reference}"),
        format!("ANG {angles}"),
        format!("SAV {}", save_name(settings.save_name)),
        "MEX".to_owned(),
    ]);
    Ok((lines.join("\r\n") + "\r\n", catalog.warnings))
}

fn formatted(values: impl Iterator<Item = f64>, digits: usize) -> Vec<String> {
    values.map(|value| fixed(value, digits)).collect()
}

fn fixed(value: f64, digits: usize) -> String {
    // A binary float is exactly halfway at d decimal places when it is an
    // odd multiple of 2^(-d-1). Move only those ties outward for JS toFixed.
    let scaled = value.abs() * f64::from(1_u32 << (digits + 1));
    let value = if scaled % 2.0 == 1.0 {
        value.abs().next_up().copysign(value)
    } else {
        value
    };
    let text = format!("{value:.digits$}");
    let bare = text.trim_end_matches('0').trim_end_matches('.');
    if bare == "-0" {
        "0".to_owned()
    } else {
        bare.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_v_checks_the_side_before_the_wavelength_limit() {
        let catalogs = Arc::new(Catalogs::new());
        let empty = json!({
            "surfaceMode": "front_only", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [], "backLayers": [],
        });
        let path = json!("unused.seq");
        let options = json!({ "step": 0.01 });
        let refusal = save(&[empty.clone(), path.clone(), options.clone()], &catalogs).unwrap_err();
        assert_eq!(refusal["code"], "emptySide");

        let mut coated = empty;
        coated["frontLayers"] = json!([{ "material": "builtin:MgF2", "thickness": 100 }]);
        let refusal = save(&[coated, path, options], &catalogs).unwrap_err();
        assert!(
            refusal["message"]
                .as_str()
                .unwrap()
                .contains("CODE V takes up to")
        );
    }

    #[test]
    fn code_v_export_rounds_only_exact_decimal_ties_away_from_zero() {
        let thickness = 62.03125_f64;
        assert_eq!(fixed(thickness.next_down(), 4), "62.0312");
        assert_eq!(fixed(thickness, 4), "62.0313");
        assert_eq!(fixed(-thickness, 4), "-62.0313");
        assert_eq!(fixed(1.0078125, 6), "1.007813");
    }
}

fn wrapped(lines: &mut Vec<String>, head: &str, values: Vec<String>) {
    let indent = " ".repeat(head.len());
    let chunks = values.chunks(8);
    let len = chunks.len();
    for (i, chunk) in chunks.enumerate() {
        let prefix = if i == 0 { head } else { &indent };
        let end = if i + 1 == len { "" } else { " &" };
        lines.push(format!("{prefix} {}{end}", chunk.join(" ")));
    }
}

fn title(text: &str) -> String {
    let title: String = text
        .chars()
        .filter(|ch| *ch != '\'')
        .map(|ch| if matches!(ch, '\r' | '\n') { ' ' } else { ch })
        .scan(0, |count, ch| {
            *count += ch.len_utf16();
            (*count <= 80).then_some(ch)
        })
        .collect();
    if title.is_empty() {
        "TFStudio coating".to_owned()
    } else {
        title
    }
}

fn save_name(text: &str) -> String {
    let mut name = String::new();
    let mut last_replaced = false;
    for ch in text.chars() {
        let keep = ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-');
        if keep {
            name.push(ch);
        } else if !last_replaced {
            name.push('_');
        }
        last_replaced = !keep;
    }
    if name.is_empty() {
        "coating".to_owned()
    } else {
        name
    }
}
