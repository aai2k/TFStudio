use super::{CallResult, Design, Options, error, json, range_notices, require_resolved};
use serde_json::Value;
use tf_color::{Illuminant, Lab, Observer, Xy, Xyz, color_report, lab_difference};
use tf_optics::cone::spectrum_in_cone;

const COLOR_BAND: [f64; 2] = [380.0, 780.0];

pub(super) fn color(design: &Design, raw: &Value) -> CallResult {
    let options = Options::new(
        "color",
        raw,
        &[
            "quantity",
            "angle",
            "pol",
            "observer",
            "illuminant",
            "step",
            "side",
            "env",
        ],
    )?;
    let quantity = options.choice("quantity", "R", &["R", "T"], "'R' or 'T'")?;
    let angle = options.angle()?;
    let pol = options.pol()?;
    let observer = options.number("observer", 2.0, "2 or 10", |value| {
        matches!(value, 2.0 | 10.0)
    })?;
    let illuminant = options.choice(
        "illuminant",
        "D65",
        &["D65", "D50", "A", "E"],
        "'D65', 'D50', 'A' or 'E'",
    )?;
    let standard_observer = if observer == 10.0 {
        Observer::Ten
    } else {
        Observer::Two
    };
    let illuminant_table = match illuminant {
        "D50" => Illuminant::D50,
        "A" => Illuminant::A,
        "E" => Illuminant::E,
        _ => Illuminant::D65,
    };
    let step = options.step()?;
    let grid = options.grid(COLOR_BAND, step, 1)?;
    let mode = options.view_side(design)?;
    require_resolved(design)?;
    let spectrum =
        spectrum_in_cone(design, &grid, angle, mode).map_err(|err| error(err.to_string()))?;
    let curve = super::polarized(&spectrum, pol);
    let values = if quantity == "T" {
        &curve.transmittance
    } else {
        &curve.reflectance
    };
    let report = color_report(&grid, values, standard_observer, illuminant_table);
    let xyz = |v: Xyz| json!({ "X": v.x, "Y": v.y, "Z": v.z });
    let xy = |v: Xy| json!({ "x": v.x, "y": v.y });
    let [r, g, b] = report.swatch(false);
    Ok(json!({
        "mode": mode.name(), "quantity": quantity, "angle": angle, "pol": pol,
        "observer": observer, "illuminant": illuminant, "step": step,
        "X": report.xyz.x, "Y": report.xyz.y, "Z": report.xyz.z,
        "x": report.xy.x, "y": report.xy.y, "white": xyz(report.white), "whiteXy": xy(report.white_xy),
        "lab": { "L": report.lab.l, "a": report.lab.a, "b": report.lab.b, "C": report.lab.chroma, "h": report.lab.hue_deg },
        "luv": { "L": report.luv.l, "u": report.luv.u, "v": report.luv.v, "C": report.luv.chroma, "h": report.luv.hue_deg, "s": report.luv.saturation },
        "uv1976": {"u": report.uv_prime.u, "v": report.uv_prime.v},
        "uv1960": {"u": report.uv_1960.u, "v": report.uv_1960.v},
        "hunterLab": {"L": report.hunter.l, "a": report.hunter.a, "b": report.hunter.b},
        "dominant": {"wavelength": report.dominant.dominant_nm, "complementary": report.dominant.complementary_nm, "purity": report.dominant.purity},
        "cct": super::wire_number(report.cct.cct_k), "duv": super::wire_number(report.cct.duv), "srgb": {"r": r, "g": g, "b": b},
        "outOfRange": range_notices(design, COLOR_BAND, mode.name())?,
    }))
}

pub(super) fn difference(args: &[Value]) -> CallResult {
    let read = |index: usize, name: &str| {
        let Some(value) = args.get(index) else {
            return Err(invalid_color(name));
        };
        let number = |key: &str| {
            value
                .get("lab")
                .and_then(|lab| lab.get(key))
                .and_then(Value::as_f64)
        };
        match (
            number("L"),
            number("a"),
            number("b"),
            value.get("illuminant"),
            value.get("observer"),
        ) {
            (Some(l), Some(a), Some(b), Some(illuminant), Some(observer)) => {
                Ok((Lab::new(l, a, b), illuminant, observer))
            }
            _ => Err(invalid_color(name)),
        }
    };
    let (a, a_light, a_observer) = read(0, "a")?;
    let (b, b_light, b_observer) = read(1, "b")?;
    let observer = |value: &Value| {
        value
            .as_f64()
            .or_else(|| value.as_str()?.parse::<f64>().ok())
    };
    if a_light != b_light
        || observer(a_observer).is_none()
        || observer(a_observer) != observer(b_observer)
    {
        return Err(error(format!(
            "colorDifference: a is under {a_light} with the {a_observer} degree observer and b under {b_light} with the {b_observer} degree observer; L*a*b* is relative to the illuminant's white, so compare two colours under one illuminant and observer"
        )));
    }
    let diff = lab_difference(&a, &b);
    Ok(
        json!({ "dL": diff.d_l, "da": diff.d_a, "db": diff.d_b, "dEab": diff.d_e_ab, "dE00": diff.d_e_00 }),
    )
}

fn invalid_color(name: &str) -> Value {
    error(format!(
        "colorDifference: {name} is one colour as color() answers it; with env 'all' it answers one per environment, in environments"
    ))
}
