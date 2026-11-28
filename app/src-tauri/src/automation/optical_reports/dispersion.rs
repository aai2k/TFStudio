use super::{Arc, CallResult, Catalogs, Design, Options, json, parse_design, wire_number};
use crate::automation::optics::unknown_material;
use serde_json::Value;
use tf_optics::{SlabRefusal, SlabValues, chromatic_dispersion_coefficient, slab_spectrum};

pub(super) fn material_dispersion(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let options = Options::new(
        "materialDispersion",
        args.get(1).unwrap_or(&Value::Null),
        &["from", "to", "thickness"],
    )?;
    let [from, to] = options.band("from", "to", [400.0, 1100.0])?;
    let thickness = options.number(
        "thickness",
        1.0,
        "a thickness in mm from 1e-9 to 100000",
        |value| (1e-9..=100_000.0).contains(&value),
    )?;
    let id = args.first().and_then(Value::as_str).unwrap_or_default();
    let design = if let Some(raw) = args.get(2).filter(|raw| !raw.is_null()) {
        parse_design(raw, catalogs)?
    } else {
        let mut design = Design::new("");
        design.catalogs = Some(Arc::clone(catalogs));
        design
    };
    let unknown = || unknown_material(id, catalogs);
    if id.is_empty() {
        return Err(unknown());
    }
    let material = design.material(id).map_err(|_| unknown())?;
    let name = if material.name().is_empty() {
        material.id()
    } else {
        material.name()
    };
    let result = slab_spectrum(&material, from, to, thickness);
    let column = |read: fn(&SlabValues) -> f64| {
        result
            .points
            .iter()
            .map(|point| wire_number(point.values.as_ref().map_or(f64::NAN, read)))
            .collect::<Vec<_>>()
    };
    let cdc: Vec<_> = result
        .points
        .iter()
        .map(|point| {
            wire_number(point.values.as_ref().map_or(f64::NAN, |value| {
                chromatic_dispersion_coefficient(value.gdd_fs2, point.wavelength_nm)
            }))
        })
        .collect();
    let outside: Vec<_> = result
        .points
        .iter()
        .map(|point| point.outside_range.then_some(name))
        .collect();
    let masked: Vec<_> = result.points.iter().filter_map(|point| {
        let reason = match point.values.as_ref().err()? {
            SlabRefusal::NoDerivatives => "third-order derivatives are unavailable",
            SlabRefusal::Extinguished => "direct pulse is extinguished at this thickness",
        };
        Some(json!({"wavelength": point.wavelength_nm, "reason": format!("{name}: {reason}"), "maximumThickness": point.maximum_thickness_mm}))
    }).collect();
    let knots: Vec<_> = result.knot_samples.iter().map(|knot| json!({
        "wavelength": knot.wavelength_nm, "gd": knot.gd_fs.map(wire_number), "gdd": knot.gdd_fs2.map(wire_number),
        "tod": knot.tod_fs3.map(wire_number), "cdc": knot.cdc_fs_per_nm.map(wire_number),
    })).collect();
    Ok(json!({
        "id": id, "name": name, "thickness": thickness, "wavelength": result.wavelengths_nm,
        "phase": column(|value| value.phase_rad.to_degrees()), "gd": column(|value| value.gd_fs),
        "gdd": column(|value| value.gdd_fs2), "cdc": cdc, "tod": column(|value| value.tod_fs3),
        "groupIndex": column(|value| value.group_index), "outside": outside, "masked": masked,
        "knots": knots, "model": result.model,
    }))
}
