//! The colour report and the colour differences against what the JavaScript TFStudio
//! computes for the same spectra and colours (`tests/data/color.json`, recorded by
//! `tools/reference/color.mjs`).

mod common;

use common::{Worst, data, scaled, scaled_or_missing};
use serde::Deserialize;
use tf_color::{Illuminant, Lab, Observer, ciede2000, color_report, lab_difference};

#[derive(Deserialize)]
struct Recorded {
    reports: Vec<Report>,
    pairs: Vec<Pair>,
}

#[derive(Deserialize)]
struct Report {
    name: String,
    observer: String,
    illuminant: String,
    lambda_nm: Vec<f64>,
    values: Vec<f64>,
    xyz: [f64; 3],
    white: [f64; 3],
    xy: [f64; 2],
    white_xy: [f64; 2],
    lab: [f64; 5],
    luv: [f64; 6],
    hunter: [f64; 3],
    uv_prime: [f64; 2],
    uv_1960: [f64; 2],
    dominant_nm: Option<f64>,
    complementary_nm: Option<f64>,
    purity: f64,
    cct_k: Option<f64>,
    duv: Option<f64>,
    locus_t_k: Option<f64>,
    rgb: String,
    rgb_fit: String,
}

#[derive(Deserialize)]
struct Pair {
    source: String,
    lab1: LabValue,
    lab2: LabValue,
    published: Option<f64>,
    de00: f64,
    difference: Difference,
}

#[derive(Deserialize)]
struct LabValue {
    #[serde(rename = "L")]
    l: f64,
    a: f64,
    b: f64,
}

impl LabValue {
    fn lab(&self) -> Lab {
        Lab::new(self.l, self.a, self.b)
    }
}

#[derive(Deserialize)]
#[allow(non_snake_case)]
struct Difference {
    dL: f64,
    da: f64,
    db: f64,
    dEab: f64,
    dE00: f64,
}

/// `rgb(r, g, b)` as the three channels.
fn channels(text: &str) -> [u8; 3] {
    let inner = text.trim_start_matches("rgb(").trim_end_matches(')');
    let mut parts = inner
        .split(',')
        .map(|p| p.trim().parse::<u8>().expect("a channel"));
    [
        parts.next().unwrap(),
        parts.next().unwrap(),
        parts.next().unwrap(),
    ]
}

/// The difference of two angles in degrees, around the turn.
fn angle_difference(a: f64, b: f64) -> f64 {
    let d = (a - b).abs() % 360.0;
    d.min(360.0 - d)
}

#[test]
fn color_reports_match_the_javascript_app() {
    let recorded: Recorded = data("color.json");
    // Every number is a sum or a quotient of a few hundred doubles done in the same order
    // as in the JavaScript, so they differ in the last digits only.
    // The cube root and the arctangent of the colour spaces, and the iteration that finds
    // the CCT, add a few more digits of difference than a sum does.
    let mut xyz = Worst::new("tristimulus", 1e-14);
    let mut chromaticity = Worst::new("chromaticity", 1e-14);
    let mut spaces = Worst::new("Lab, Luv, Hunter, uv", 1e-12);
    let mut hue = Worst::new("hue angle, degrees", 1e-11);
    let mut locus = Worst::new("dominant wavelength", 1e-12);
    let mut purity = Worst::new("purity", 1e-12);
    let mut temperature = Worst::new("CCT and locus T", 1e-12);
    let mut duv = Worst::new("Duv", 1e-12);
    let mut swatch_misses = 0;
    for r in &recorded.reports {
        let at = || format!("{} / {} observer / {}", r.name, r.observer, r.illuminant);
        let observer = Observer::from_name(&r.observer).unwrap();
        let illuminant = Illuminant::from_name(&r.illuminant).unwrap();
        let report = color_report(&r.lambda_nm, &r.values, observer, illuminant);

        for (name, got, reference) in [
            ("X", report.xyz.x, r.xyz[0]),
            ("Y", report.xyz.y, r.xyz[1]),
            ("Z", report.xyz.z, r.xyz[2]),
            ("Xw", report.white.x, r.white[0]),
            ("Yw", report.white.y, r.white[1]),
            ("Zw", report.white.z, r.white[2]),
        ] {
            xyz.check(scaled(got, reference, 1.0), || format!("{name}, {}", at()));
        }
        for (name, got, reference) in [
            ("x", report.xy.x, r.xy[0]),
            ("y", report.xy.y, r.xy[1]),
            ("xw", report.white_xy.x, r.white_xy[0]),
            ("yw", report.white_xy.y, r.white_xy[1]),
            ("u'", report.uv_prime.u, r.uv_prime[0]),
            ("v'", report.uv_prime.v, r.uv_prime[1]),
            ("u", report.uv_1960.u, r.uv_1960[0]),
            ("v", report.uv_1960.v, r.uv_1960[1]),
        ] {
            chromaticity.check(scaled(got, reference, 1.0), || format!("{name}, {}", at()));
        }
        for (name, got, reference) in [
            ("L*", report.lab.l, r.lab[0]),
            ("a*", report.lab.a, r.lab[1]),
            ("b*", report.lab.b, r.lab[2]),
            ("C*ab", report.lab.chroma, r.lab[3]),
            ("L*uv", report.luv.l, r.luv[0]),
            ("u*", report.luv.u, r.luv[1]),
            ("v*", report.luv.v, r.luv[2]),
            ("C*uv", report.luv.chroma, r.luv[3]),
            ("suv", report.luv.saturation, r.luv[5]),
            ("Hunter L", report.hunter.l, r.hunter[0]),
            ("Hunter a", report.hunter.a, r.hunter[1]),
            ("Hunter b", report.hunter.b, r.hunter[2]),
        ] {
            spaces.check(scaled(got, reference, 1.0), || format!("{name}, {}", at()));
        }
        // A hue has no direction where the chroma is rounding noise, as it is for the
        // white itself.
        for (name, got, reference, chroma) in [
            ("hab", report.lab.hue_deg, r.lab[4], r.lab[3]),
            ("huv", report.luv.hue_deg, r.luv[4], r.luv[3]),
        ] {
            if chroma > 1e-6 {
                hue.check(angle_difference(got, reference), || {
                    format!("{name}, {}", at())
                });
            }
        }
        locus.check(
            scaled_or_missing(report.dominant.dominant_nm, r.dominant_nm, 1.0),
            || format!("dominant, {}", at()),
        );
        locus.check(
            scaled_or_missing(report.dominant.complementary_nm, r.complementary_nm, 1.0),
            || format!("complementary, {}", at()),
        );
        purity.check(scaled(report.dominant.purity, r.purity, 1.0), at);
        temperature.check(
            scaled_or_missing(Some(report.cct.cct_k), r.cct_k, 1.0),
            || format!("CCT, {}", at()),
        );
        temperature.check(
            scaled_or_missing(Some(report.cct.locus_k), r.locus_t_k, 1.0),
            || format!("locus T, {}", at()),
        );
        duv.check(scaled_or_missing(Some(report.cct.duv), r.duv, 1.0), at);

        // A swatch channel is an integer: it can differ by one only where the value sits
        // on a rounding boundary.
        for (got, text) in [
            (report.swatch(false), &r.rgb),
            (report.swatch(true), &r.rgb_fit),
        ] {
            let reference = channels(text);
            for (g, e) in got.iter().zip(reference) {
                if g.abs_diff(e) > 0 {
                    swatch_misses += 1;
                    println!("  swatch channel {g} against {e}: {}", at());
                }
            }
        }
    }
    xyz.report();
    chromaticity.report();
    spaces.report();
    hue.report();
    locus.report();
    purity.report();
    temperature.report();
    duv.report();
    println!("  swatch channels differing from the JavaScript: {swatch_misses}");
    assert_eq!(swatch_misses, 0);
}

#[test]
fn ciede2000_matches_the_javascript_app_and_the_published_values() {
    let recorded: Recorded = data("color.json");
    let mut difference = Worst::new("CIEDE2000", 1e-12);
    let mut components = Worst::new("dL, da, db, dE*ab", 1e-13);
    // Sharma, Wu and Dalal, Table 1, give each difference to four decimals.
    let mut published = Worst::new("published, absolute", 5e-5);
    let mut published_count = 0;
    for p in &recorded.pairs {
        let at = || format!("{}: {:?}", p.source, (p.lab1.l, p.lab1.a, p.lab1.b));
        let (one, two) = (p.lab1.lab(), p.lab2.lab());
        let got = ciede2000(&one, &two);
        difference.check(scaled(got, p.de00, 1.0), at);
        assert_eq!(p.de00, p.difference.dE00);
        let full = lab_difference(&one, &two);
        for (got, reference) in [
            (full.d_l, p.difference.dL),
            (full.d_a, p.difference.da),
            (full.d_b, p.difference.db),
            (full.d_e_ab, p.difference.dEab),
            (full.d_e_00, p.difference.dE00),
        ] {
            components.check(scaled(got, reference, 1.0), at);
        }
        if let Some(value) = p.published {
            published_count += 1;
            published.check((got - value).abs(), at);
        }
    }
    difference.report();
    components.report();
    published.report();
    assert_eq!(
        published_count, 8,
        "the eight pairs of Sharma, Wu and Dalal"
    );
}
