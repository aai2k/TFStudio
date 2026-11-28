use super::{
    CallResult, Design, MAX_POINTS, Options, error, json, positive, range_notices, require_resolved,
};
use num_complex::Complex64;
use serde_json::Value;
use tf_design::thermal_base_id;
use tf_optics::{
    AdmittanceSide, DesignField, FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldProfile,
    FieldSide, Locus, LocusPlane, LocusPolarization, admittance_loci, design_field,
    reflection_coefficient,
};

pub(super) fn admittance(design: &Design, raw: &Value) -> CallResult {
    let options = Options::new(
        "admittance",
        raw,
        &["wavelength", "angle", "side", "plane", "env"],
    )?;
    let mode = options.one_side(design)?;
    let wavelength = options.wavelength(design)?;
    let angle = options.angle()?;
    let plane = options.choice(
        "plane",
        "admittance",
        &["admittance", "reflection"],
        "'admittance' or 'reflection'",
    )?;
    let (side, incident) = if mode == "back" {
        (AdmittanceSide::Back, design.exit_medium())
    } else {
        (AdmittanceSide::Front, design.incident_medium())
    };
    let substrate = design.substrate.material.as_str();
    let view = if plane == "reflection" {
        LocusPlane::Reflection
    } else {
        LocusPlane::Admittance
    };
    let empty = || empty_side("admittance", mode, "layers");
    let stored = if mode == "back" {
        &design.back_layers
    } else {
        &design.front_layers
    };
    if stored.is_empty() {
        return Err(empty());
    }
    require_resolved(design)?;
    let loci = admittance_loci(
        design,
        side,
        wavelength,
        angle,
        LocusPolarization::Both,
        view,
    )
    .map_err(|err| error(err.to_string()))?
    .ok_or_else(empty)?;
    let medium = |id: &str| json!({"material": thermal_base_id(id), "name": material_name(design, id)});
    Ok(json!({
        "mode": mode, "wavelength": wavelength, "angle": angle, "plane": plane,
        "incident": medium(incident), "substrate": medium(substrate),
        "s": locus(design, &loci[0], substrate), "p": locus(design, &loci[1], substrate),
        "outOfRange": range_notices(design, [wavelength; 2], mode)?,
    }))
}

fn material_name(design: &Design, id: &str) -> String {
    design
        .material(id)
        .ok()
        .filter(|material| !material.name().is_empty())
        .map_or_else(|| id.into(), |material| material.name().into())
}

fn complex(z: Complex64) -> Value {
    json!({"re": z.re, "im": z.im})
}

fn locus(design: &Design, locus: &Locus, substrate: &str) -> Value {
    let boundary = |layer, material, admittance| {
        json!({
            "layer": layer, "material": thermal_base_id(material), "name": material_name(design, material),
            "Y": complex(admittance), "gamma": complex(reflection_coefficient(admittance, locus.incident)),
        })
    };
    let mut boundaries = vec![boundary(0, substrate, locus.substrate)];
    boundaries.extend(locus.arcs.iter().map(|arc| {
        boundary(
            arc.layer_number,
            arc.material_id.as_str(),
            locus.interfaces[arc.position],
        )
    }));
    let arcs: Vec<_> = locus
        .arcs
        .iter()
        .map(|arc| {
            json!({
                "layer": arc.layer_number, "material": thermal_base_id(&arc.material_id), "re": arc.re, "im": arc.im,
            })
        })
        .collect();
    json!({"eta0": complex(locus.incident), "etaSubstrate": complex(locus.substrate),
        "boundaries": boundaries, "arcs": arcs})
}

fn empty_side(call: &str, side: &str, layers: &str) -> Value {
    json!({"code": "emptySide", "message": format!("{call}: the {side} has no {layers}"),
        "fields": {"call": call, "side": side}})
}

pub(super) fn electric_field(design: &Design, raw: &Value) -> CallResult {
    let options = Options::new(
        "electricField",
        raw,
        &[
            "wavelength",
            "angle",
            "side",
            "pointsPerLayer",
            "depthUnit",
            "reference",
            "env",
        ],
    )?;
    let mode = options.one_side(design)?;
    let wavelength = options.wavelength(design)?;
    let angle = options.angle()?;
    let points_per_layer = options.number(
        "pointsPerLayer",
        FIELD_SAMPLES_PER_LAYER as f64,
        "a whole number of samples across a layer, 2 or more",
        |value| value >= 2.0 && value.fract() == 0.0,
    )?;
    let depth_unit = options.choice(
        "depthUnit",
        "nm",
        &["nm", "OT", "QWOT", "FWOT"],
        "'nm', 'OT', 'QWOT' or 'FWOT'",
    )?;
    let reference = options
        .raw
        .get("reference")
        .map(|_| options.number("reference", 0.0, "a wavelength in nm above 0", positive))
        .transpose()?;

    let (side, stored) = if mode == "back" {
        (FieldSide::Back, &design.back_layers)
    } else {
        (FieldSide::Front, &design.front_layers)
    };
    let mut numbers: Vec<_> = stored
        .iter()
        .enumerate()
        .filter_map(|(i, layer)| {
            (layer.is_present() && layer.material.as_deref().is_some_and(|id| !id.is_empty()))
                .then_some(if mode == "back" {
                    i + 1
                } else {
                    stored.len() - i
                })
        })
        .collect();
    let empty = || empty_side("electricField", mode, "layer thicker than 0 nm");
    if numbers.is_empty() {
        return Err(empty());
    }
    if mode == "back" {
        numbers.reverse();
    }
    let samples = numbers.len() as f64 * points_per_layer + 1.0;
    if samples > MAX_POINTS as f64 {
        return Err(error(format!(
            "electricField: {samples} samples (layers times points per layer) is more than {MAX_POINTS}; take fewer points per layer"
        )));
    }

    require_resolved(design)?;
    let mut computed = design.clone();
    let layers = if mode == "back" {
        &mut computed.back_layers
    } else {
        &mut computed.front_layers
    };
    layers.retain(|layer| layer.material.as_deref().is_some_and(|id| !id.is_empty()));
    let field = design_field(
        &computed,
        side,
        wavelength,
        angle,
        FieldPolarization::Average,
        reference,
        points_per_layer as usize,
    )
    .map_err(|err| error(err.to_string()))?
    .ok_or_else(empty)?;
    let (Some(s), Some(p), Some(average)) = (&field.s, &field.p, &field.average) else {
        return Err(error("electricField: the profile has no polarized field"));
    };
    let (depth_unit, depth, depth_bounds) = depth_scale(&field, s, depth_unit);
    let layers: Vec<_> = field.layers.iter().zip(numbers).enumerate().map(|(i, (layer, number))| json!({
        "number": number, "material": thermal_base_id(&layer.material_id), "start": s.layer_bounds_nm[i], "end": s.layer_bounds_nm[i + 1],
        "depthStart": depth_bounds[i], "depthEnd": depth_bounds[i + 1],
    })).collect();
    // Macleod, Thin-Film Optical Filters, ch. 3. The legacy Electric Field window
    // scales the normalized profile to the field of a 1 W/m² incident beam.
    let vacuum_amplitude = (2.0_f64 / (8.854_187_812_8e-12 * 2.997_924_58e8)).sqrt();
    let incident_amplitude = vacuum_amplitude / field.incident_index.sqrt();
    Ok(json!({
        "mode": mode, "wavelength": wavelength, "angle": angle, "reference": field.reference_nm,
        "depthUnit": depth_unit, "pointsPerLayer": points_per_layer, "z": s.z_nm, "depth": depth, "layers": layers,
        "s": field_curves(s, incident_amplitude), "p": field_curves(p, incident_amplitude),
        "avg": field_curves(average, incident_amplitude), "incidentAmplitude": incident_amplitude,
        "outOfRange": range_notices(design, [wavelength; 2], mode)?,
    }))
}

fn depth_scale<'a>(
    field: &DesignField,
    profile: &FieldProfile,
    depth_unit: &'a str,
) -> (&'a str, Vec<f64>, Vec<f64>) {
    let factor = match depth_unit {
        "QWOT" => 4.0 / field.reference_nm,
        "FWOT" => 1.0 / field.reference_nm,
        _ => 1.0,
    };
    let mut optical = vec![0.0];
    for layer in &field.layers {
        optical.push(optical[optical.len() - 1] + layer.reference_index * layer.thickness_nm);
    }
    if depth_unit == "nm" || optical.iter().any(|x| !x.is_finite()) {
        return ("nm", profile.z_nm.clone(), profile.layer_bounds_nm.clone());
    }
    let mut layer = 0;
    let physical = &profile.layer_bounds_nm;
    let depth = profile
        .z_nm
        .iter()
        .map(|z| {
            while layer + 1 < field.layers.len() && *z >= physical[layer + 1] {
                layer += 1;
            }
            (optical[layer] + field.layers[layer].reference_index * (*z - physical[layer])) * factor
        })
        .collect();
    (
        depth_unit,
        depth,
        optical.into_iter().map(|z| z * factor).collect(),
    )
}

fn field_curves(profile: &FieldProfile, incident_amplitude: f64) -> Value {
    let amplitude: Vec<_> = profile
        .e2
        .iter()
        .map(|x| {
            x.is_finite()
                .then(|| x.max(0.0).sqrt() * incident_amplitude)
        })
        .collect();
    json!({"e2": profile.e2, "e2Tangential": profile.e2_tangential, "e2Normal": profile.e2_normal,
        "amplitude": amplitude})
}
