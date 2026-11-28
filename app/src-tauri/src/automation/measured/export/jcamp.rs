use super::{Curve, convert_wavelength, printed, scale_value};

pub(super) fn document(curves: &[Curve], design_name: &str, unit: &str, percent: bool) -> String {
    if curves.is_empty() {
        return String::new();
    }
    let mut lines = Vec::new();
    if curves.len() > 1 {
        lines.extend([
            format!("##TITLE={design_name} (measured)"),
            "##JCAMP-DX=4.24".into(),
            "##DATA TYPE=LINK".into(),
            format!("##BLOCKS={}", curves.len()),
        ]);
    }
    for curve in curves {
        jcamp_block(&mut lines, curve, unit, percent);
    }
    if curves.len() > 1 {
        lines.push("##END=".into());
    }
    lines.join("\r\n") + "\r\n"
}

fn jcamp_block(lines: &mut Vec<String>, curve: &Curve, unit: &str, percent: bool) {
    let x_unit = match unit {
        "um" => "MICROMETERS",
        "cm-1" => "1/CM",
        _ => "NANOMETERS",
    };
    let y_unit = match curve.quantity {
        "R" => "REFLECTANCE",
        "T" => "TRANSMITTANCE",
        "A" => "ABSORPTANCE",
        _ => "ARBITRARY UNITS",
    };
    let units = if percent && y_unit != "ARBITRARY UNITS" {
        format!("% {y_unit}")
    } else {
        y_unit.to_owned()
    };
    let name = if curve.name.is_empty() {
        "Spectrum"
    } else {
        curve.name
    };
    let points: Vec<_> = curve
        .points
        .iter()
        .map(|&(x, y)| (convert_wavelength(x, unit), scale_value(y, percent)))
        .collect();
    let n = points.len();
    let first = points[0].0;
    let last = points[n - 1].0;
    lines.extend([
        format!("##TITLE={name}"),
        "##JCAMP-DX=4.24".into(),
        "##DATA TYPE=UV/VIS SPECTRUM".into(),
        format!("##XUNITS={x_unit}"),
        format!("##YUNITS={units}"),
        "##XFACTOR=1.0".into(),
        "##YFACTOR=1.0".into(),
        format!("##FIRSTX={}", fmt(first)),
        format!("##LASTX={}", fmt(last)),
        format!("##FIRSTY={}", fmt(points[0].1)),
        format!("##NPOINTS={n}"),
    ]);
    if curve.aoi != 0.0 || curve.pol != "avg" {
        let angle = format!("{:E}", curve.aoi);
        let (mantissa, exponent) = angle.split_once('E').expect("scientific notation");
        let exponent: i16 = exponent.parse().expect("decimal exponent");
        lines.push(format!("##$TFSTUDIO AOI DEG={mantissa}E{exponent:+03}"));
        lines.push(format!("##$TFSTUDIO POLARIZATION={}", curve.pol));
    }
    if let Some(step) = uniform_step(&points) {
        xydata(lines, &points, step);
    } else {
        lines.push("##XYPOINTS=(XY..XY)".into());
        for chunk in points.chunks(4) {
            let row: Vec<_> = chunk
                .iter()
                .map(|&(x, y)| format!("{},{}", fmt(x), fmt(y)))
                .collect();
            lines.push(row.join(" "));
        }
    }
    lines.push("##END=".into());
}

fn fmt(number: f64) -> String {
    printed(number, "0")
}

fn uniform_step(points: &[(f64, f64)]) -> Option<f64> {
    let n = points.len();
    let first = points[0].0;
    let last = points[n - 1].0;
    if n == 1 {
        return Some(1.0);
    }
    let d = points[1].0 - first;
    let uniform = n == 2
        || (d.abs() > 0.0
            && points
                .windows(2)
                .all(|pair| ((pair[1].0 - pair[0].0) - d).abs() <= d.abs() * 1e-4));
    uniform.then_some((last - first) / (n - 1) as f64)
}

fn xydata(lines: &mut Vec<String>, points: &[(f64, f64)], step: f64) {
    lines.extend([
        format!("##DELTAX={}", fmt(step)),
        "##XYDATA=(X++(Y..Y))".into(),
    ]);
    let first = points[0].0;
    for (i, chunk) in points.chunks(6).enumerate() {
        let mut row = vec![fmt(first + (i * 6) as f64 * step)];
        row.extend(chunk.iter().map(|&(_, y)| fmt(y)));
        lines.push(row.join(" "));
    }
}
