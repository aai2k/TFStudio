use super::{
    CURVE_KEYS, CallResult, Grade, RowOptions, RowReader, SIDES, Scan, add_slices, check_options,
    choice, curve_values, curves, derived_layer, layers_of, material, modified, number,
    require_resolved, row_list,
};
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use tf_design::{Design, Layer};

const RANGES: [&str; 2] = ["short", "long"];
const SIGMA: &str = "a roughness in nm, 0 or more";

#[derive(Clone, Copy)]
struct Roughness {
    sigma: f64,
    short: bool,
}

pub(in crate::automation::production) fn roughness(design: &Design, options: &Value) -> CallResult {
    let call = "roughness";
    check_options(
        call,
        options,
        &[
            "sigma",
            "range",
            "interfaces",
            "start",
            "end",
            "step",
            "angle",
            "side",
            "env",
        ],
    )?;
    let scan = Scan::new(call, design, options)?;
    let sigma = number((call, options), "sigma", 1.0, SIGMA, |n| n >= 0.0)?;
    let range = choice(call, options, "range", "long", &RANGES)?;
    let counts = layers_of(design).map(|layers| {
        if layers.iter().any(Layer::is_present) {
            layers.len() + 1
        } else {
            0
        }
    });
    let fields = &["side", "interface", "sigma", "range"];
    let mut reader = RowReader {
        call,
        mode: scan.mode,
        counts,
        fields,
        seen: HashSet::new(),
    };
    let mut specs = counts.map(|count| {
        vec![
            Roughness {
                sigma,
                short: range == "short"
            };
            count
        ]
    });
    for (i, row) in row_list(call, options, "interfaces", fields)?
        .iter()
        .enumerate()
    {
        let path = format!("interfaces[{i}]");
        let (side, interface) = reader.read(&path, row)?;
        let options = RowOptions {
            call,
            row,
            path: &path,
        };
        let sigma = options.number("sigma", sigma, SIGMA, |n| n >= 0.0)?;
        let short = options.choice("range", range, &RANGES)? == "short";
        specs[side][interface] = Roughness { sigma, short };
    }
    require_resolved(design)?;
    let active = || {
        specs
            .iter()
            .enumerate()
            .filter(|(side, _)| scan.active(*side))
            .flat_map(|(_, values)| values)
    };
    let long_range = active().any(|spec| spec.sigma > 0.0 && !spec.short);
    let has_short = active().any(|spec| spec.sigma > 0.0 && spec.short);
    let smooth = scan.evaluate(call, design)?;
    let (coarse, thinned) = rough_design(design, &scan, &specs, 16)?;
    let coarse = scan.evaluate(call, &coarse)?;
    let rough = if has_short {
        let (fine, _) = rough_design(design, &scan, &specs, 32)?;
        let fine = scan.evaluate(call, &fine)?;
        CURVE_KEYS
            .into_iter()
            .zip(curve_values(&fine).into_iter().zip(curve_values(&coarse)))
            .take(6)
            .map(|(key, (fine, coarse))| {
                (
                    key.into(),
                    json!(
                        fine.iter()
                            .zip(coarse)
                            .map(|(f, c)| (4.0 * f - c) / 3.0)
                            .collect::<Vec<_>>()
                    ),
                )
            })
            .collect::<Map<_, _>>()
    } else {
        curves(&coarse, 6)
    };
    let loss: Vec<_> = smooth
        .average
        .reflectance
        .iter()
        .zip(&smooth.average.transmittance)
        .enumerate()
        .map(|(i, (r, t))| {
            (r + t)
                - (rough["R"][i].as_f64().unwrap_or(f64::NAN)
                    + rough["T"][i].as_f64().unwrap_or(f64::NAN))
        })
        .collect();
    Ok(json!({
        "mode": scan.mode.name(), "angle": scan.angle, "wavelength": scan.wavelengths,
        "smooth": curves(&smooth, 6), "rough": rough, "loss": loss, "thinned": thinned,
        "longRange": long_range, "outOfRange": scan.range_notices(design),
    }))
}

fn rough_design(
    design: &Design,
    scan: &Scan,
    specs: &[Vec<Roughness>; 2],
    slices: usize,
) -> Result<(Design, Vec<Value>), Value> {
    let mut rough = modified(design);
    let mut thinned = Vec::new();
    let materials = rough.materials.get_or_insert_with(Map::new);
    let substrate = design.substrate.material.as_str();
    for (side, out) in [&mut rough.front_layers, &mut rough.back_layers]
        .into_iter()
        .enumerate()
    {
        if !scan.active(side) || specs[side].is_empty() {
            continue;
        }
        let outer = if side == 0 {
            design.incident_medium()
        } else {
            design.exit_medium()
        };
        let mut deposited = std::mem::take(out);
        if side == 0 {
            deposited.reverse();
        }
        let face = RoughFace {
            side: SIDES[side],
            substrate,
            outer,
            specs: &specs[side],
            slices,
        };
        face.build(&deposited, out, materials, &mut thinned)?;
        if side == 0 {
            out.reverse();
        }
    }
    Ok((rough, thinned))
}

struct RoughFace<'a> {
    side: &'a str,
    substrate: &'a str,
    outer: &'a str,
    specs: &'a [Roughness],
    slices: usize,
}

impl RoughFace<'_> {
    fn build(
        &self,
        deposited: &[Layer],
        out: &mut Vec<Layer>,
        materials: &mut Map<String, Value>,
        thinned: &mut Vec<Value>,
    ) -> Result<(), Value> {
        for (k, spec) in self.specs.iter().enumerate() {
            let base = k.checked_sub(1).map(|i| &deposited[i]);
            let transition = spec.sigma > 0.0 && base.is_none_or(Layer::is_present);
            let thickness = 2.0 * spec.sigma;
            if let Some(base) = base {
                let mut host = base.clone();
                if transition {
                    let left = base.thickness_nm() - thickness;
                    if left < 0.0 {
                        thinned.push(json!({ "side": self.side, "number": k }));
                    }
                    host.thickness_nm = Some(left.max(0.0));
                }
                out.push(host);
            }
            if !transition {
                continue;
            }
            let above = deposited[k..]
                .iter()
                .find(|layer| layer.is_present())
                .map_or(self.outer, material);
            let ids = [base.map_or(self.substrate, material), above];
            let label = format!("{}:{k}", self.side);
            if spec.short {
                add_slices(
                    materials,
                    out,
                    ids,
                    Grade {
                        thickness,
                        profile: "linear",
                        slices: self.slices,
                    },
                    &label,
                )?;
            } else {
                let id = format!("__scatter:{label}");
                materials.insert(
                    id.clone(),
                    json!({ "id": id, "scatterOf": ids, "sigmaNm": spec.sigma }),
                );
                out.push(derived_layer(id, thickness));
            }
        }
        Ok(())
    }
}
