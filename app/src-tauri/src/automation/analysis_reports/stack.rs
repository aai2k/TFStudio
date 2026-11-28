use super::{CallResult, ReportOptions, error};
use crate::automation::wire::wire_number;
use crate::automation::{optics, parse_design};
use serde_json::{Map, Value, json};
use std::sync::Arc;
use tf_design::{Design, Layer, Side, ThicknessUnit, mirror_layers, thermal_base_id};
use tf_materials::Catalogs;
use tf_optics::{EvalMode, resolve_eval_mode};

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let facts = name == "designFacts";
    let keys: &[&str] = if facts {
        &["side"]
    } else {
        &["wavelength", "side", "env"]
    };
    let opts = ReportOptions::parse(name, args, keys)?;
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let default_mode = if facts {
        counted_mode(&design)
    } else {
        resolve_eval_mode(&design)
    };
    let mode = view_mode(&opts, default_mode)?;
    if facts {
        return Ok(design_facts(&design, mode));
    }

    let wavelength = opts.float(
        "wavelength",
        design.reference_wavelength_nm(),
        "a wavelength in nm above 0",
        |n| n > 0.0,
    )?;
    let sides = sides_of(mode);
    if sides.iter().all(|&side| design.layers(side).is_empty()) {
        return Err(no_layers(name, mode, false));
    }
    validate_materials(&design)?;
    let notices = optics::range_notices_for(&design, [wavelength, wavelength], mode)?;
    let mut answer = if name == "layerThicknesses" {
        let rows: Vec<_> = sides
            .iter()
            .flat_map(|&side| thickness_rows(&design, side, wavelength, mode == EvalMode::Total))
            .collect();
        json!({"rows": rows})
    } else {
        profile(&design, mode, wavelength)?
    };
    answer["mode"] = json!(mode.name());
    answer["wavelength"] = json!(wavelength);
    answer["outOfRange"] = json!(notices);
    Ok(answer)
}

fn counted_mode(design: &Design) -> EvalMode {
    match design.surface_mode() {
        "back_only" => EvalMode::Back,
        "both_independent" => EvalMode::Total,
        _ => EvalMode::Front,
    }
}

fn view_mode(opts: &ReportOptions<'_>, default: EvalMode) -> Result<EvalMode, Value> {
    let name = opts.string(
        "side",
        default.name(),
        &["front", "back", "total"],
        "'front', 'back' or 'total'",
    )?;
    Ok(EvalMode::from_name(name).unwrap_or(default))
}

fn sides_of(mode: EvalMode) -> &'static [Side] {
    match mode {
        EvalMode::Front => &[Side::Front],
        EvalMode::Back => &[Side::Back],
        EvalMode::Total => &[Side::Front, Side::Back],
    }
}

fn profile(design: &Design, mode: EvalMode, wavelength: f64) -> CallResult {
    let mut layers = Vec::new();
    for &side in sides_of(mode) {
        layers.extend(profile_layers(
            design,
            side,
            wavelength,
            mode == EvalMode::Total,
        )?);
    }
    if layers.is_empty() {
        return Err(no_layers("indexProfile", mode, true));
    }
    let mut thickness = 0.0;
    let mut optical_thickness = 0.0;
    for layer in &layers {
        let d = layer["thickness"].as_f64().unwrap_or_default();
        thickness += d;
        optical_thickness += d * layer["n"].as_f64().unwrap_or(f64::NAN);
    }
    let (incident, substrate) = profile_media(design, mode, wavelength)?;
    Ok(json!({
        "incident": incident, "substrate": substrate, "layers": layers,
        "thickness": wire_number(thickness), "opticalThickness": wire_number(optical_thickness),
    }))
}

fn profile_media(
    design: &Design,
    mode: EvalMode,
    wavelength: f64,
) -> Result<(Value, Value), Value> {
    if mode == EvalMode::Total {
        let Some(thickness) = design.substrate.thickness_mm.filter(|&d| d > 0.0) else {
            return Ok((Value::Null, Value::Null));
        };
        let mut substrate = material_point(design, &design.substrate.material, wavelength)?;
        substrate["thickness"] = json!(thickness);
        return Ok((Value::Null, substrate));
    }
    let medium = if mode == EvalMode::Back {
        design.exit_medium()
    } else {
        design.incident_medium()
    };
    let incident = material_point(design, medium, wavelength)?;
    let substrate = material_point(design, &design.substrate.material, wavelength)?;
    Ok((incident, substrate))
}

fn no_layers(name: &str, mode: EvalMode, thin: bool) -> Value {
    if mode == EvalMode::Total {
        if thin {
            return json!({"code": "noLayers", "fields": {"call": name, "thin": true},
                "message": format!("{name}: the design has no layer thicker than 0 nm")});
        }
        return json!({"code": "noLayers", "fields": {"call": name},
            "message": format!("{name}: the design has no layers; add them with insertLayer or stackFromFormula")});
    }
    let side = mode.name();
    let layers = if name == "indexProfile" {
        "layer thicker than 0 nm"
    } else {
        "layers"
    };
    json!({"code": "emptySide", "fields": {"call": name, "side": side}, "message": format!("{name}: the {side} has no {layers}")})
}

pub(super) fn validate_materials(design: &Design) -> Result<(), Value> {
    let missing = design.unresolved_materials();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )))
    }
}

fn side_name(side: Side) -> &'static str {
    match side {
        Side::Front => "front",
        Side::Back => "back",
    }
}

fn material_point(design: &Design, id: &str, wavelength: f64) -> CallResult {
    let nk = design
        .material(id)
        .map_err(|err| error(err.to_string()))?
        .nk(wavelength);
    Ok(json!({"material": thermal_base_id(id), "n": wire_number(nk.n), "k": wire_number(nk.k)}))
}

fn thickness_rows(design: &Design, side: Side, wavelength: f64, total: bool) -> Vec<Value> {
    design.table_layers(side).into_iter().enumerate().map(|(index, layer)| {
        let d = layer.thickness_nm();
        let optical = layer.material.as_deref().and_then(|_| design.layer_material(layer).ok())
            .map(|mat| mat.nk(wavelength).n * d);
        let mut row = json!({
            "number": index + 1, "material": layer.material.as_deref().map(thermal_base_id),
            "thickness": d, "opticalThickness": optical.map(wire_number), "qwot": optical.map(|ot| wire_number(4.0 * ot / wavelength)),
            "fwot": optical.map(|ot| wire_number(ot / wavelength))
        });
        if total {
            row["side"] = json!(side_name(side));
        }
        row
    }).collect()
}

fn profile_layers(
    design: &Design,
    side: Side,
    wavelength: f64,
    total: bool,
) -> Result<Vec<Value>, Value> {
    let mut layers: Vec<_> = design.layers(side).iter().enumerate().collect();
    if side == Side::Back && !total {
        layers.reverse();
    }
    let mut depth = 0.0;
    let mut rows = Vec::new();
    for (index, layer) in layers {
        let d = layer.thickness_nm();
        let Some(id) = layer
            .material
            .as_deref()
            .filter(|id| !id.is_empty() && d > 0.0)
        else {
            continue;
        };
        let nk = design
            .layer_material(layer)
            .map_err(|err| error(err.to_string()))?
            .nk(wavelength);
        let number = match side {
            Side::Front => design.front_layers.len() - index,
            Side::Back => index + 1,
        };
        let mut row = json!({"number": number, "material": thermal_base_id(id), "n": wire_number(nk.n), "k": wire_number(nk.k),
            "thickness": d, "start": wire_number(depth), "end": wire_number(depth + d)});
        if total {
            row["side"] = json!(side_name(side));
        }
        depth += d;
        rows.push(row);
    }
    Ok(rows)
}

fn design_facts(design: &Design, mode: EvalMode) -> Value {
    let front = if mode == EvalMode::Back {
        &[]
    } else {
        design.front_layers.as_slice()
    };
    let mirrored;
    let back = if mode == EvalMode::Front {
        &[]
    } else if design.surface_mode() == "symmetric" {
        mirrored = mirror_layers(&design.front_layers);
        mirrored.as_slice()
    } else {
        design.back_layers.as_slice()
    };
    let wavelength = design.reference_wavelength_nm();
    let mut counts = Map::new();
    let mut thickness = 0.0;
    let mut optical = Some(0.0);
    for layer in front.iter().chain(back) {
        let d = layer.thickness_nm();
        thickness += d;
        let id = layer.material.as_deref().unwrap_or("undefined");
        optical = optical
            .zip(design.material(id).ok())
            .map(|(sum, material)| sum + material.nk(wavelength).n * d);
        let count = counts.entry(id.to_owned()).or_insert(json!(0));
        *count = json!(count.as_u64().unwrap_or_default() + 1);
    }
    let qwot = |layer: &Layer| {
        layer
            .material
            .as_deref()
            .filter(|id| design.index_at_reference(id) > 0.0)
            .and_then(|_| design.thickness_in(layer, ThicknessUnit::Qwot))
    };
    json!({
        "mode": mode.name(), "wavelength": wavelength, "thickness": wire_number(thickness), "opticalThickness": optical.map(wire_number),
        "layerCounts": counts, "qwot": {
            "front": front.iter().rev().map(qwot).collect::<Vec<_>>(),
            "back": back.iter().map(qwot).collect::<Vec<_>>(),
        },
    })
}
